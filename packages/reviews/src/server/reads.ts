import type { ChangeId, FindingId, ProjectId, ShapingId } from "@livespec/contracts";
import type { ChangeFact } from "../domain/change-fact.ts";
import type { Finding } from "../domain/finding.ts";
import type { Round } from "../domain/round.ts";
import { readRepo, type ReviewsServiceDeps } from "./deps.ts";
import { handOverFindings } from "./handoff.ts";
import type { ShapingFact } from "./ports.ts";

/** A finding as listed: verdicts latest first, `disputed` when the latest one is a refutation. */
export type FindingView = Finding & { disputed: boolean };

export type RoundView = Round & { findings: FindingView[] };

export type DeferredChange = {
  kind: "change";
  changeId: ChangeId;
  name: string;
  stage: ChangeFact["stage"];
  status: string;
  phaseId?: string;
  priority: string;
};

export type DeferredShaping = {
  kind: "shaping";
  shapingId: ShapingId;
  title: string;
  status: string;
  changes: { changeId: ChangeId; name: string; stage: ChangeFact["stage"]; status: string }[];
};

export type DeferredRow = {
  findingId: FindingId;
  originChangeId: ChangeId;
  title: string;
  severity: string;
  reason: string;
  target: DeferredChange | DeferredShaping;
  handoffLost: boolean;
};

/** What the reviews of a change's incoming finding show; equal to the `changes` shape. */
export type IncomingFinding = Readonly<{
  findingId: string;
  title: string;
  severity: string;
  location: string;
  evidence: string;
  fix: string;
  originChangeId: ChangeId;
  reason: string;
}>;

function viewOf(finding: Finding): FindingView {
  const verdicts = finding.verdicts.toReversed();
  return { ...finding, verdicts, disputed: verdicts[0]?.verdict === "refuted" };
}

/** Every round with its findings: two queries, whatever the number of findings. */
export function listFindings(
  deps: ReviewsServiceDeps,
  changeId: ChangeId,
): Promise<readonly RoundView[]> {
  return deps.tracer.span(
    "reviews.listFindings",
    async () => {
      const repo = readRepo(deps);
      const rounds = await repo.roundsOfChange(changeId);
      if (rounds.length === 0) return [];
      const findings = await repo.findingsOfChange(changeId);
      return rounds.map((round) => ({
        ...round,
        findings: findings.filter((f) => f.roundId === round.id).map(viewOf),
      }));
    },
    { "change.id": changeId },
  );
}

const asChange = (c: ChangeFact): DeferredShaping["changes"][number] => ({
  changeId: c.id,
  name: c.name,
  stage: c.stage,
  status: c.status,
});

function changeRow(fact: ChangeFact): DeferredRow["target"] | undefined {
  if (fact.closeOutcome === "merged") return undefined;
  return {
    kind: "change",
    changeId: fact.id,
    name: fact.name,
    stage: fact.stage,
    status: fact.status,
    ...(fact.phase === undefined ? {} : { phaseId: fact.phase.id }),
    priority: fact.priority,
  };
}

/** Listed until every created change is closed and at least one is merged. */
function shapingTarget(
  shaping: ShapingFact,
  changes: ReadonlyMap<ChangeId, ChangeFact>,
): { target: DeferredShaping; finished: boolean; lost: boolean } {
  const created = shaping.changeIds.flatMap((id) => changes.get(id) ?? []);
  const target: DeferredShaping = {
    kind: "shaping",
    shapingId: shaping.id,
    title: shaping.title,
    status: shaping.status,
    changes: created.map(asChange),
  };
  const known = created.length === shaping.changeIds.length && created.length > 0;
  const closed = known && created.every((c) => c.stage === "closed");
  const merged = created.some((c) => c.closeOutcome === "merged");
  const abandonedAll = closed && !merged;
  return {
    target,
    finished: closed && merged,
    lost: shaping.status === "declined" || abandonedAll,
  };
}

const UNKNOWN = "unknown";

const unknownChange = (changeId: ChangeId): DeferredChange => ({
  kind: "change",
  changeId,
  name: UNKNOWN,
  stage: "closed",
  status: UNKNOWN,
  priority: UNKNOWN,
});

const unknownShaping = (shapingId: ShapingId): DeferredShaping => ({
  kind: "shaping",
  shapingId,
  title: UNKNOWN,
  status: UNKNOWN,
  changes: [],
});

function rowOf(
  finding: Finding,
  target: DeferredRow["target"],
  handoffLost: boolean,
): DeferredRow | undefined {
  const reason = finding.disposition?.reason;
  if (reason === undefined) return undefined;
  return {
    findingId: finding.id,
    originChangeId: finding.changeId,
    title: finding.title,
    severity: finding.severity,
    reason,
    target,
    handoffLost,
  };
}

function deferredRow(
  finding: Finding,
  changes: ReadonlyMap<ChangeId, ChangeFact>,
  shapings: ReadonlyMap<ShapingId, ShapingFact>,
): DeferredRow | undefined {
  const d = finding.disposition;
  if (d === undefined) return undefined;
  if (d.kind === "moved-to-change" || d.kind === "new-change") {
    const fact = changes.get(d.changeId);
    // A target the facts no longer know is a lost hand-off, not a dropped row.
    if (fact === undefined) return rowOf(finding, unknownChange(d.changeId), true);
    const target = changeRow(fact);
    return target === undefined
      ? undefined
      : rowOf(finding, target, fact.closeOutcome === "abandoned");
  }
  if (d.kind !== "needs-shaping") return undefined;
  const shaping = shapings.get(d.shapingId);
  if (shaping === undefined) return rowOf(finding, unknownShaping(d.shapingId), true);
  const { target, finished, lost } = shapingTarget(shaping, changes);
  return finished ? undefined : rowOf(finding, target, lost);
}

/** Handed-off findings whose target work is not finished: one query and one call per port. */
export function listDeferredFindings(
  deps: ReviewsServiceDeps,
  projectId: ProjectId,
): Promise<readonly DeferredRow[]> {
  return deps.tracer.span(
    "reviews.listDeferredFindings",
    async () => {
      const handed = await readRepo(deps).handedOff(projectId);
      if (handed.length === 0) return [];
      const [facts, shapingFacts] = await Promise.all([
        deps.changes.ofProject(projectId),
        deps.shapings.ofProject(projectId),
      ]);
      const changes = new Map(facts.map((c) => [c.id, c]));
      const shapings = new Map(shapingFacts.map((s) => [s.id, s]));
      return handed.flatMap((f) => deferredRow(f, changes, shapings) ?? []);
    },
    { "project.id": projectId },
  );
}

const locationText = (f: Finding): string =>
  f.location.kind === "file"
    ? f.location.line === undefined
      ? f.location.path
      : `${f.location.path}:${f.location.line}`
    : f.location.ref;

const asIncoming = (f: Finding): IncomingFinding => ({
  findingId: f.id,
  title: f.title,
  severity: f.severity,
  location: locationText(f),
  evidence: f.evidence,
  fix: f.fix,
  originChangeId: f.changeId,
  reason: f.disposition?.reason ?? "",
});

/** Findings moved or turned into a change that target this change. */
export function incomingFindings(
  deps: ReviewsServiceDeps,
  changeId: ChangeId,
): Promise<readonly IncomingFinding[]> {
  return deps.tracer.span(
    "reviews.incomingFindings",
    async () => (await readRepo(deps).incoming(changeId)).map(asIncoming),
    { "change.id": changeId },
  );
}

/**
 * The incoming findings a new context Input of the change lists: those whose handoff the main
 * session does not hold.
 */
export function findingsForContext(
  deps: ReviewsServiceDeps,
  changeId: ChangeId,
): Promise<readonly IncomingFinding[]> {
  return deps.tracer.span(
    "reviews.findingsForContext",
    async () => {
      const found = await readRepo(deps).incoming(changeId);
      if (found.length === 0) return [];
      const held = await deps.handoff.held(changeId);
      return found.filter((f) => held?.handoffs.has(f.id) !== true).map(asIncoming);
    },
    { "change.id": changeId },
  );
}

/** Hands over every incoming finding the change's main session lacks. */
export function handOverIncoming(deps: ReviewsServiceDeps, changeId: ChangeId): Promise<void> {
  return deps.tracer.span(
    "reviews.handOverIncoming",
    async () => handOverFindings(deps, changeId, await readRepo(deps).incoming(changeId)),
    { "change.id": changeId },
  );
}
