import { parseId } from "@livespec/contracts";
import type { ForgeItemLookup, ForgeItemsService } from "@livespec/forge-items";
import type { Project, ProjectService } from "@livespec/projects";
import { parseReference, type ForgeItemRef, type Reference } from "@livespec/references";
import type { ReferenceSearch, Resolution } from "@livespec/references/server";
import { forgeUrl } from "../domain/forge-url.ts";
import type { ForgeItemView, RefView } from "../domain/views.ts";
import type { ResolveForgeItemArg, ResolveRefArg } from "../schemas/references.schema.ts";

export type ReferencesServiceDeps = {
  search: Pick<ReferenceSearch, "resolveMany">;
  projects: Pick<ProjectService, "get">;
  forgeItems: Pick<ForgeItemsService, "load" | "lookup">;
};

export const UNKNOWN_PROJECT = "unknown-project";

const REFRESH_WAIT_MS = 2_000;

/** One view per arg, in input order; `UNKNOWN_PROJECT` when an arg names a project that does not exist. */
export type ReferencesService = {
  resolveRefs(args: readonly ResolveRefArg[]): Promise<readonly RefView[] | typeof UNKNOWN_PROJECT>;
  resolveForgeItems(
    args: readonly ResolveForgeItemArg[],
  ): Promise<readonly ForgeItemView[] | typeof UNKNOWN_PROJECT>;
  /**
   * Reads the items from the forge, every one when `force`, else those without a recent copy.
   * Returns after at most 2 000 ms; a read still running is stored when it ends.
   */
  refresh(
    projectId: string,
    items: readonly ForgeItemRef[],
    force: boolean,
  ): Promise<void | typeof UNKNOWN_PROJECT>;
};

const MISSING: RefView = { status: "missing", referencedVersion: 0 };

function viewOf(resolution: Resolution): RefView {
  if (resolution.status === "missing") return resolution;
  const { item } = resolution;
  return {
    status: resolution.status,
    kind: item.kind,
    title: item.title,
    path: item.path,
    state: item.state,
    open: item.open,
    referencedVersion: resolution.referencedVersion,
    version: item.version,
  };
}

/** Indexes of the args of each project, in first-seen order. */
function indexesByProject(args: readonly { projectId: string }[]): Map<string, number[]> {
  const groups = new Map<string, number[]>();
  for (const [i, arg] of args.entries()) {
    groups.set(arg.projectId, [...(groups.get(arg.projectId) ?? []), i]);
  }
  return groups;
}

/** The project, `undefined` when it does not exist; other read failures throw. */
async function projectOf(
  projects: Pick<ProjectService, "get">,
  raw: string,
): Promise<Project | undefined> {
  const id = parseId("project", raw);
  if (!id.ok) return undefined;
  const found = await projects.get(id.value);
  if (found.ok) return found.value;
  const code: string = found.error.code;
  if (code === "project-not-found") return undefined;
  throw new Error(`project read failed: ${code}`);
}

function forgeViewOf(
  { kind, number }: ResolveForgeItemArg,
  repo: Project["repo"],
  lookup: ForgeItemLookup,
): ForgeItemView {
  const base = { number, kind, url: forgeUrl(repo, kind, number), due: lookup.due };
  if (lookup.status !== "known") return { status: lookup.status, ...base };
  const { title, state } = lookup.item;
  return { status: "known", ...base, title, state };
}

type Parsed = { index: number; ref: Reference };

function parsedRefs(args: readonly ResolveRefArg[], indexes: readonly number[]): Parsed[] {
  return indexes.flatMap((index) => {
    const ref = parseReference(args[index]?.ref ?? "");
    return ref.ok ? [{ index, ref: ref.value }] : [];
  });
}

export function createReferencesService(deps: ReferencesServiceDeps): ReferencesService {
  return {
    async resolveRefs(args) {
      const views: RefView[] = args.map(() => MISSING);
      for (const [raw, indexes] of indexesByProject(args)) {
        const project = await projectOf(deps.projects, raw);
        if (project === undefined) return UNKNOWN_PROJECT;
        const valid = parsedRefs(args, indexes);
        if (valid.length === 0) continue;
        const resolved = await deps.search.resolveMany(
          project.id,
          valid.map((p) => p.ref),
        );
        valid.forEach((p, n) => {
          const resolution = resolved[n];
          if (resolution !== undefined) views[p.index] = viewOf(resolution);
        });
      }
      return views;
    },

    async resolveForgeItems(args) {
      const views: ForgeItemView[] = [];
      for (const [raw, indexes] of indexesByProject(args)) {
        const project = await projectOf(deps.projects, raw);
        if (project === undefined) return UNKNOWN_PROJECT;
        const asked = indexes.flatMap((index) => {
          const arg = args[index];
          return arg === undefined ? [] : [{ index, arg }];
        });
        const found = await deps.forgeItems.lookup(
          project.id,
          asked.map(({ arg }) => ({ kind: arg.kind, number: arg.number })),
        );
        asked.forEach(({ index, arg }, n) => {
          const lookup = found[n];
          if (lookup !== undefined) views[index] = forgeViewOf(arg, project.repo, lookup);
        });
      }
      return views;
    },

    async refresh(projectId, items, force) {
      const project = await projectOf(deps.projects, projectId);
      if (project === undefined) return UNKNOWN_PROJECT;
      const mode = force ? "now" : "if-old";
      await deps.forgeItems.load(project.id, items, mode, REFRESH_WAIT_MS);
      return undefined;
    },
  };
}
