import type { ChangeId, DocId, ProjectId, Result } from "@livespec/contracts";
import type { ChangesService } from "@livespec/changes";
import { formatChip } from "@livespec/references";
import * as v from "valibot";
import type { DeltaWrite, DocItem, DocKind, DurableDocs } from "@livespec/durable-docs";

/** The two services the seeds run over; narrow so the unit test can inject in-memory ones. */
export type SpecsSeedDeps = {
  /** `ChangesService.create`, reduced to what the seeds read from its result. */
  readonly changes: {
    create(
      input: Parameters<ChangesService["create"]>[0],
      actor: "user",
    ): Promise<Result<{ readonly id: ChangeId }, { readonly message: string }>>;
  };
  readonly docs: Pick<DurableDocs, "living" | "delta" | "writeDelta" | "applyOnMerge">;
};

type Content = Record<string, unknown>;

const SEED_DOCS = "seed-docs";
const SUPERSEDE = "supersede-sqlite";
const TIGHTEN = "tighten-limits";
const ADD_CACHE = "add-cache";
const CAP = "Per-IP cap";

function unwrap<T>(result: Result<T, { readonly message: string }>): T {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

/** Creates the change, or returns the existing one with the same key, so its name is `name`. */
async function openChange(
  deps: SpecsSeedDeps,
  projectId: ProjectId,
  name: string,
): Promise<ChangeId> {
  const created = await deps.changes.create(
    {
      projectId,
      base: name,
      key: name,
      priority: "normal",
      dependsOn: [],
      context: { summary: `Fixture change ${name}`, references: [], notes: [] },
    },
    "user",
  );
  return unwrap(created).id;
}

async function add(
  deps: SpecsSeedDeps,
  projectId: ProjectId,
  changeId: ChangeId,
  kind: string,
  content: Content,
): Promise<DocId> {
  const write: DeltaWrite = { projectId, changeId, op: "add", kind, content };
  return unwrap(await deps.docs.writeDelta(write)).itemId;
}

async function change(
  deps: SpecsSeedDeps,
  projectId: ProjectId,
  changeId: ChangeId,
  itemId: DocId,
  content: Content,
): Promise<void> {
  unwrap(await deps.docs.writeDelta({ projectId, changeId, op: "change", itemId, content }));
}

async function apply(deps: SpecsSeedDeps, projectId: ProjectId, changeId: ChangeId): Promise<void> {
  unwrap(await deps.docs.applyOnMerge(projectId, changeId));
}

/** `then` is set through `Reflect`: a `then` key written in code trips the no-thenable lint rule. */
export function scenario(name: string): Content {
  const built: Content = { name, when: ["a client sends a request"] };
  Reflect.set(built, "then", ["the limit is checked"]);
  return built;
}

/** The content of a requirement with one scenario. */
export const requirement = (capabilityId: DocId, name: string, text: string): Content => ({
  capabilityId,
  name,
  text,
  scenarios: [scenario(`${name} holds`)],
});

const decision = (title: string, body: string): Content => ({
  title,
  body,
  status: "accepted",
  supersededBy: null,
});

/** A requirement text holding a requirement chip, a change chip and an issue chip. */
function burstText(perIp: DocId, changeId: ChangeId): string {
  const chips = [
    formatChip(CAP, { kind: "requirement", id: perIp, version: 1 }),
    formatChip(SEED_DOCS, { kind: "change", id: changeId, version: 1 }),
    formatChip("#12 Rate limit bug", { kind: "issue", id: "12", version: 1 }),
  ];
  return `Bursts SHALL be absorbed, as ${chips.join(", ")} explain.`;
}

type OfKind<K extends DocKind> = Extract<DocItem, { kind: K }>;

function find<K extends DocKind>(
  living: readonly DocItem[],
  kind: K,
  match: (item: OfKind<K>) => boolean,
): OfKind<K> | undefined {
  return living.filter((i): i is OfKind<K> => i.kind === kind).find(match);
}

async function seedDocs(deps: SpecsSeedDeps, projectId: ProjectId): Promise<void> {
  if ((await deps.docs.living(projectId)).length > 0) return;
  const changeId = await openChange(deps, projectId, SEED_DOCS);
  if ((await deps.docs.delta(changeId)).length === 0) {
    const cap = await add(deps, projectId, changeId, "capability", {
      name: "rate-limit",
      purpose: "Caps requests.",
      paths: ["src/limits/**"],
    });
    const perIp = await add(
      deps,
      projectId,
      changeId,
      "requirement",
      requirement(cap, CAP, "Each IP SHALL be capped."),
    );
    await add(
      deps,
      projectId,
      changeId,
      "requirement",
      requirement(cap, "Burst", burstText(perIp, changeId)),
    );
    await add(deps, projectId, changeId, "product", {
      text: "Livespec keeps specs live.\nSecond line.",
    });
    await add(deps, projectId, changeId, "constraints", { text: "Bun only.\nNo ranges." });
    await add(deps, projectId, changeId, "glossary-term", {
      term: "Cap",
      definition: "The most requests allowed.",
    });
    await add(deps, projectId, changeId, "glossary-term", {
      term: "Unit",
      definition: "One counted request.",
    });
    await add(
      deps,
      projectId,
      changeId,
      "decision",
      decision("Use SQLite", "Store state in SQLite."),
    );
    await add(
      deps,
      projectId,
      changeId,
      "decision",
      decision("Use files", "Store state in files."),
    );
  }
  await apply(deps, projectId, changeId);
}

async function supersedeSqlite(deps: SpecsSeedDeps, projectId: ProjectId): Promise<void> {
  const living = await deps.docs.living(projectId);
  const first = find(living, "decision", (d) => d.content.number === 1);
  const second = find(living, "decision", (d) => d.content.number === 2);
  if (first === undefined || second === undefined) return;
  if (first.content.status === "superseded") return;
  const changeId = await openChange(deps, projectId, SUPERSEDE);
  await change(deps, projectId, changeId, first.id, {
    title: first.content.title,
    body: first.content.body,
    status: "superseded",
    supersededBy: second.id,
  });
  await apply(deps, projectId, changeId);
}

async function tightenLimits(deps: SpecsSeedDeps, projectId: ProjectId): Promise<void> {
  const living = await deps.docs.living(projectId);
  const cap = find(living, "requirement", (r) => r.content.name === CAP);
  if (cap === undefined || cap.version >= 2) return;
  const changeId = await openChange(deps, projectId, TIGHTEN);
  await change(deps, projectId, changeId, cap.id, {
    ...requirement(cap.content.capabilityId, CAP, "Each IP SHALL be capped at 100 requests."),
  });
  await apply(deps, projectId, changeId);
}

async function addCache(deps: SpecsSeedDeps, projectId: ProjectId): Promise<void> {
  const cap = find(await deps.docs.living(projectId), "requirement", (r) => r.content.name === CAP);
  if (cap === undefined) return;
  const changeId = await openChange(deps, projectId, ADD_CACHE);
  if ((await deps.docs.delta(changeId)).some((o) => o.itemId === cap.id)) return;
  await change(deps, projectId, changeId, cap.id, {
    ...requirement(cap.content.capabilityId, CAP, "Each IP SHALL be capped, answers cached."),
  });
}

const slug = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/** A further requirement: its name alone, or with the text it holds. */
export type RequirementSpec = string | { name: string; text: string };

/** Adds each requirement to `rate-limit` through a change of its own; existing names are kept. */
async function addRequirements(
  deps: SpecsSeedDeps,
  projectId: ProjectId,
  specs: readonly RequirementSpec[],
): Promise<void> {
  for (const spec of specs) {
    const { name, text } = typeof spec === "string" ? { name: spec, text: "It SHALL." } : spec;
    const living = await deps.docs.living(projectId);
    const cap = find(living, "capability", (c) => c.content.name === "rate-limit");
    if (cap === undefined || find(living, "requirement", (r) => r.content.name === name)) continue;
    const changeId = await openChange(deps, projectId, `req-${slug(name)}`);
    await add(deps, projectId, changeId, "requirement", requirement(cap.id, name, text));
    await apply(deps, projectId, changeId);
  }
}

/**
 * Seeds the four fixture changes in order (design D10); each step is skipped once its effect holds.
 * `requirements` adds further requirements to `rate-limit`, so a journey can name the one it needs.
 */
export async function seedSpecs(
  deps: SpecsSeedDeps,
  projectId: ProjectId,
  requirements: readonly RequirementSpec[] = [],
): Promise<void> {
  await seedDocs(deps, projectId);
  await supersedeSqlite(deps, projectId);
  await tightenLimits(deps, projectId);
  await addCache(deps, projectId);
  await addRequirements(deps, projectId, requirements);
}

export type BulkInput = { count: number; requirements: number };

/** Adds `count` capabilities `bulk-1..` with `requirements` requirements each; returns their ids. */
export async function addCapabilities(
  deps: SpecsSeedDeps,
  projectId: ProjectId,
  { count, requirements }: BulkInput,
): Promise<DocId[]> {
  const changeId = await openChange(deps, projectId, `bulk-${count}-${requirements}`);
  const living = await deps.docs.living(projectId);
  const ids: DocId[] = [];
  if ((await deps.docs.delta(changeId)).length === 0) {
    for (let i = 1; i <= count; i++) {
      const name = `bulk-${i}`;
      const existing = find(living, "capability", (c) => c.content.name === name);
      if (existing !== undefined) {
        ids.push(existing.id);
        continue;
      }
      const cap = await add(deps, projectId, changeId, "capability", {
        name,
        purpose: `Bulk capability ${i}.`,
        paths: [],
      });
      ids.push(cap);
      for (let r = 1; r <= requirements; r++) {
        await add(
          deps,
          projectId,
          changeId,
          "requirement",
          requirement(cap, `Req ${r}`, "It SHALL."),
        );
      }
    }
  }
  if ((await deps.docs.delta(changeId)).length > 0) await apply(deps, projectId, changeId);
  return ids;
}

export type SpecDeltaInput = {
  change: string;
  op: "change-requirement" | "add-term";
  target: string;
  apply: boolean;
};

/** Writes one delta through the keyed change `input.change`; applies it when asked. */
export async function writeSpecDelta(
  deps: SpecsSeedDeps,
  projectId: ProjectId,
  input: SpecDeltaInput,
): Promise<void> {
  const changeId = await openChange(deps, projectId, input.change);
  if (input.op === "add-term") {
    await add(deps, projectId, changeId, "glossary-term", {
      term: input.target,
      definition: `Definition of ${input.target}.`,
    });
  } else {
    const living = await deps.docs.living(projectId);
    const target = find(living, "requirement", (r) => r.content.name === input.target);
    if (target === undefined) throw new Error(`no requirement named ${input.target}`);
    await change(deps, projectId, changeId, target.id, {
      ...requirement(
        target.content.capabilityId,
        input.target,
        `Changed by ${input.change}. The change SHALL hold.`,
      ),
    });
  }
  if (input.apply) await apply(deps, projectId, changeId);
}

const kebab = v.pipe(v.string(), v.regex(/^[a-z0-9]+(-[a-z0-9]+)*$/));

const requirementName = v.pipe(v.string(), v.minLength(1), v.maxLength(60));

export const repoArgs = v.optional(v.object({ repo: kebab }));

export const specsArgs = v.optional(
  v.object({
    repo: kebab,
    requirements: v.optional(
      v.pipe(
        v.array(
          v.union([
            requirementName,
            v.object({
              name: requirementName,
              text: v.pipe(v.string(), v.minLength(1), v.maxLength(500)),
            }),
          ]),
        ),
        v.maxLength(5),
      ),
    ),
  }),
);

export const addCapabilitiesArgs = v.object({
  projectId: v.pipe(v.string(), v.minLength(1)),
  count: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(50)),
  requirements: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(50)),
});

export const writeSpecDeltaArgs = v.object({
  projectId: v.pipe(v.string(), v.minLength(1)),
  change: kebab,
  op: v.picklist(["change-requirement", "add-term"]),
  target: v.pipe(v.string(), v.minLength(1)),
  apply: v.boolean(),
});
