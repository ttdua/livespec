import type { ChangeId, DocId, ProjectId } from "@livespec/contracts";
import type { DeltaWrite, DocItem } from "@livespec/durable-docs";
import { formatChip, type Reference } from "@livespec/references";
import {
  changeDocumentReference,
  specDeltaReference,
} from "#lib/server/composition/change-agent/draft-references.ts";
import {
  createChange,
  FINDINGS,
  issueSource,
  openShaping,
  proposedChange,
  unwrap,
  type StepContext,
} from "./board-seed-steps.ts";
import type { RequestScenario } from "../schemas/request-seed.ts";
import type { RequestSeedPorts } from "./request-seed-ports.ts";
import { requirement, scenario } from "./specs-seed.ts";

/** The requirement the delta of `writeGateDrafts` removes; the specs must hold it. */
export const REMOVED_REQUIREMENT = "Socket fallback";
/** The requirement the delta of `writeGateDrafts` adds, with the scenario `DRAFT_SCENARIO`. */
export const ADDED_REQUIREMENT = "Retry after";
export const DRAFT_SCENARIO = "Burst";

const LARGE = { capabilities: 5, requirements: 5, chips: 10, issueBase: 200 } as const;

type Requirement = Extract<DocItem, { kind: "requirement" }>;

export type Drafted = Readonly<{
  projectId: ProjectId;
  changeId: ChangeId;
}>;

async function livingRequirement(
  ports: RequestSeedPorts,
  projectId: ProjectId,
  name: string,
): Promise<Requirement> {
  for (const item of await ports.specs.docs.living(projectId)) {
    if (item.kind === "requirement" && item.content.name === name) return item;
  }
  throw new Error(`seed: no requirement named ${name}`);
}

async function writeDocument(ports: RequestSeedPorts, changeId: ChangeId): Promise<void> {
  const fields = {
    problem: "Bursts from one address starve the others.",
    scope: "The request limiter",
    outOfScope: "Billing",
    design: "A sliding window per client IP.",
  };
  unwrap(await ports.changes.writeDocument(changeId, fields, "agent"));
}

async function write(ports: RequestSeedPorts, delta: DeltaWrite): Promise<DocId> {
  return unwrap(await ports.specs.docs.writeDelta(delta)).itemId;
}

/**
 * Writes the change document and a spec delta that changes `cited`, adds `ADDED_REQUIREMENT` and
 * a glossary term, and removes `REMOVED_REQUIREMENT`.
 */
export async function writeGateDrafts(
  ports: RequestSeedPorts,
  { projectId, changeId }: Drafted,
  cited: string,
): Promise<void> {
  const target = await livingRequirement(ports, projectId, cited);
  const removed = await livingRequirement(ports, projectId, REMOVED_REQUIREMENT);
  const of = { projectId, changeId };
  await writeDocument(ports, changeId);
  await write(ports, {
    ...of,
    op: "change",
    itemId: target.id,
    content: {
      ...requirement(target.content.capabilityId, cited, ""),
      text: "Each client IP SHALL be capped, answers cached.",
      scenarios: target.content.scenarios,
    },
  });
  await write(ports, {
    ...of,
    op: "add",
    kind: "requirement",
    content: {
      ...requirement(target.content.capabilityId, ADDED_REQUIREMENT, "It SHALL say when."),
      scenarios: [scenario(DRAFT_SCENARIO), scenario(`${ADDED_REQUIREMENT} holds`)],
    },
  });
  await write(ports, { ...of, op: "remove", itemId: removed.id });
  const term = { term: "Window", definition: "The time a cap counts over." };
  await write(ports, { ...of, op: "add", kind: "glossary-term", content: term });
}

type Chips = Readonly<{ cited: Reference; issue: (number: number) => Reference }>;

/** The text of requirement `n`: the first ten hold a chip, issues and requirements in turn. */
function largeText(n: number, { cited, issue }: Chips): string {
  if (n >= LARGE.chips) return `Route ${n} SHALL be capped.`;
  const number = LARGE.issueBase + n;
  const chip =
    n % 2 === 0 ? formatChip(`#${number}`, issue(number)) : formatChip("Per-IP cap", cited);
  return `Route ${n} SHALL be capped, as ${chip} asks.`;
}

/** Writes the change document and a delta of 30 operations over 5 new capabilities. */
export async function writeLargeDrafts(
  ports: RequestSeedPorts,
  { projectId, changeId }: Drafted,
  chips: Chips,
): Promise<void> {
  const of = { projectId, changeId, op: "add" } as const;
  await writeDocument(ports, changeId);
  for (let c = 0; c < LARGE.capabilities; c++) {
    const content = { name: `area-${c + 1}`, purpose: `Caps area ${c + 1}.`, paths: [] };
    const capability = await write(ports, { ...of, kind: "capability", content });
    for (let r = 0; r < LARGE.requirements; r++) {
      const n = c * LARGE.requirements + r;
      const added = requirement(capability, `Route ${n} cap`, largeText(n, chips));
      await write(ports, { ...of, kind: "requirement", content: added });
    }
  }
}

/** The change document and the spec delta of a change, cited at their current versions. */
export async function draftEvidence(
  ports: RequestSeedPorts,
  { projectId, changeId }: Drafted,
): Promise<readonly Reference[]> {
  const document = await ports.changes.document(changeId);
  const delta = await ports.drafts.draft(projectId, changeId);
  if (document === undefined || delta === undefined) {
    throw new Error(`seed: change ${changeId} holds no drafts`);
  }
  return [
    changeDocumentReference(changeId, document.version),
    specDeltaReference(changeId, delta.revision),
  ];
}

export type ShapingScenario = Extract<RequestScenario, `shaping-review${string}`>;

export const isShapingScenario = (name: RequestScenario): name is ShapingScenario =>
  name.startsWith("shaping-review");

/** The brief of "Brief is shown in full". */
function fullBrief(amended: ChangeId) {
  return {
    decisions: ["keep the default at 100"],
    changes: [
      {
        ...proposedChange("rate-limit", []),
        constraints: ["At most 100 requests per minute"],
        openQuestions: ["Is the limit per route?"],
      },
      { ...proposedChange("per-ip-cap", []), dependsOn: [{ proposed: 0 }] },
    ],
    amendments: [{ changeId: amended, note: "also cover #12", covers: [12] }],
  };
}

/** Submits a brief for review; returns the ids `request`, `shaping` and `add-login`. */
export async function seedShapingReview(
  ports: RequestSeedPorts,
  ctx: StepContext,
  variant: ShapingScenario,
): Promise<Record<string, string>> {
  const amended = await createChange(ctx, "add-login");
  if (variant === "shaping-review-taken") await createChange(ctx, "rate-limit");
  const id = await openShaping(ctx, "Rate limits", [issueSource(12)]);
  unwrap(await ctx.ports.shapings.recordFindings(id, FINDINGS, "agent"));
  const brief =
    variant === "shaping-review-no-change"
      ? { noChangeReason: "already fixed by add-login" }
      : fullBrief(amended);
  unwrap(await ctx.ports.shapings.submitBrief(id, brief, "agent"));
  const { state } = unwrap(await ports.shapings.get(id));
  if (state.stage !== "active" || state.review === undefined) {
    throw new Error(`seed: shaping ${id} is not in review`);
  }
  return { request: state.review.requestId, shaping: id, "add-login": amended };
}
