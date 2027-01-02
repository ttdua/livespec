import type { Change, ChangeDocument, ChangeRepository } from "@livespec/changes";
import { parseId, type ChangeId, type ProjectId } from "@livespec/contracts";
import type { DurableDocs, SpecDraft } from "@livespec/durable-docs";
import type { Reference } from "@livespec/references";
import type { ReferenceSearch, Resolution } from "@livespec/references/server";
import type { Unit, UnitRepository } from "@livespec/units";

/** Where drafts are read from at each resolution. */
export type DraftSources = {
  readonly changes: Pick<ChangeRepository, "get" | "document">;
  readonly docs: Pick<DurableDocs, "draft">;
  readonly plans: Pick<UnitRepository, "plan" | "units">;
};

const DOCUMENT_PREFIX = "change-document:";
const DELTA_PREFIX = "spec-delta:";
const PLAN_PREFIX = "unit-plan:";

/** The reference to the change document of a change at a document version. */
export const changeDocumentReference = (changeId: ChangeId, version: number): Reference => ({
  kind: "document",
  id: `${DOCUMENT_PREFIX}${changeId}`,
  version,
});

/** The reference to the spec delta of a change at a delta revision. */
export const specDeltaReference = (changeId: ChangeId, revision: number): Reference => ({
  kind: "document",
  id: `${DELTA_PREFIX}${changeId}`,
  version: revision,
});

/** The reference to the plan of a change at a plan revision. */
export const unitPlanReference = (changeId: ChangeId, revision: number): Reference => ({
  kind: "document",
  id: `${PLAN_PREFIX}${changeId}`,
  version: revision,
});

type DraftOf = { readonly prefix: string; readonly changeId: ChangeId };

/** The draft a reference names; `undefined` for every other reference. */
function draftNamedBy({ kind, id }: Reference): DraftOf | undefined {
  if (kind !== "document") return undefined;
  const prefix = [DOCUMENT_PREFIX, DELTA_PREFIX, PLAN_PREFIX].find((known) => id.startsWith(known));
  if (prefix === undefined) return undefined;
  const changeId = parseId("change", id.slice(prefix.length));
  return changeId.ok ? { prefix, changeId: changeId.value } : undefined;
}

type Draft = Readonly<{ version: number; title: string; text: string; updatedAt: Date }>;

const HEADINGS = [
  ["problem", "Problem"],
  ["scope", "Scope"],
  ["outOfScope", "Out of scope"],
  ["design", "Design"],
] as const;

function documentDraft(change: Change, document: ChangeDocument): Draft {
  const sections = HEADINGS.flatMap(([field, heading]) => {
    const written = document[field];
    return written === undefined ? [] : [`## ${heading}\n${written}`];
  });
  return {
    version: document.version,
    title: `Change document of ${change.name}`,
    text: sections.join("\n\n"),
    updatedAt: document.updatedAt,
  };
}

function deltaDraft(change: Change, { revision, updatedAt, ops }: SpecDraft): Draft {
  const operations = ops.map(({ op, kind, itemId, content }) => {
    const header = `${op} ${kind} ${itemId}`;
    return content === null ? header : `${header}\n${JSON.stringify(content, null, 2)}`;
  });
  return {
    version: revision,
    title: `Spec delta of ${change.name}`,
    text: operations.join("\n\n"),
    updatedAt,
  };
}

const listed = (values: readonly string[]): string =>
  values.length === 0 ? "none" : values.join(", ");

function unitText({ name, contract, classification }: Unit, at: number): string {
  const { covers, scenarios, files, depends, verify } = contract;
  const { difficulty, tags, buildMode, buildModeBy } = classification;
  return [
    `## ${at + 1}. ${name}`,
    `Difficulty: ${difficulty}`,
    `Tags: ${listed(tags)}`,
    `Build mode: ${buildMode} by ${buildModeBy}`,
    `Covers: ${listed(covers)}`,
    ...scenarios.map((s) => `Scenario: ${s.requirementId} ${s.name}`),
    `Files: ${listed(files)}`,
    `Depends: ${listed(depends)}`,
    `Verify: ${verify}`,
  ].join("\n");
}

async function planDraft(plans: DraftSources["plans"], change: Change): Promise<Draft | undefined> {
  const plan = await plans.plan(change.id);
  if (plan === undefined) return undefined;
  const units = (await plans.units(change.id)).filter((unit) => !unit.dropped);
  if (units.length === 0) return undefined;
  return {
    version: plan.revision,
    title: `Plan of ${change.name}`,
    text: units.map(unitText).join("\n\n"),
    updatedAt: plan.revisedAt,
  };
}

async function draftIn(
  { changes, docs, plans }: DraftSources,
  projectId: ProjectId,
  { prefix, changeId }: DraftOf,
): Promise<Draft | undefined> {
  const change = await changes.get(changeId);
  if (change === undefined || change.projectId !== projectId) return undefined;
  if (prefix === DOCUMENT_PREFIX) {
    const document = await changes.document(changeId);
    return document === undefined ? undefined : documentDraft(change, document);
  }
  if (prefix === PLAN_PREFIX) return planDraft(plans, change);
  const delta = await docs.draft(projectId, changeId);
  return delta === undefined ? undefined : deltaDraft(change, delta);
}

async function resolveDraft(
  sources: DraftSources,
  projectId: ProjectId,
  reference: Reference,
  named: DraftOf,
): Promise<Resolution> {
  const referencedVersion = reference.version;
  const draft = await draftIn(sources, projectId, named);
  if (draft === undefined) return { status: "missing", referencedVersion };
  const { kind, id } = reference;
  return {
    status: draft.version === referencedVersion ? "current" : "changed",
    referencedVersion,
    item: { kind, id, path: "", state: "draft", open: true, ...draft },
  };
}

type ChipResolutions = Awaited<ReturnType<ReferenceSearch["resolveText"]>>;

/**
 * `search` that also resolves the change document, the spec delta and the plan of the project's
 * changes, from their sources. A draft is `missing` when it was not written, has no operation or
 * unit or belongs to another project; `search` never returns one.
 */
export function withDraftReferences(
  search: ReferenceSearch,
  sources: DraftSources,
): ReferenceSearch {
  const withDrafts = (projectId: ProjectId, chips: ChipResolutions) =>
    Promise.all(
      chips.map(async ({ chip, resolution }) => {
        const named = draftNamedBy(chip.reference);
        if (named === undefined) return { chip, resolution };
        const draft = await resolveDraft(sources, projectId, chip.reference, named);
        return { chip, resolution: draft };
      }),
    );
  return {
    search: (projectId, query, options) => search.search(projectId, query, options),
    resolve: (projectId, reference) => {
      const named = draftNamedBy(reference);
      return named === undefined
        ? search.resolve(projectId, reference)
        : resolveDraft(sources, projectId, reference, named);
    },
    resolveMany: async (projectId, references) => {
      const others = references.filter((ref) => draftNamedBy(ref) === undefined);
      const fromSearch = others.length === 0 ? [] : await search.resolveMany(projectId, others);
      let next = 0;
      return Promise.all(
        references.map((reference) => {
          const named = draftNamedBy(reference);
          if (named !== undefined) return resolveDraft(sources, projectId, reference, named);
          const resolution = fromSearch[next++];
          if (resolution === undefined) throw new Error("reference resolution missing");
          return Promise.resolve(resolution);
        }),
      );
    },
    resolveText: async (projectId, text) =>
      withDrafts(projectId, await search.resolveText(projectId, text)),
    resolveTexts: async (projectId, texts) => {
      const all = await search.resolveTexts(projectId, texts);
      return Promise.all(all.map((chips) => withDrafts(projectId, chips)));
    },
  };
}
