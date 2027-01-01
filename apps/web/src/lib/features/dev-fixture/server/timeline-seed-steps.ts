import type {
  ChangeId,
  ProjectId,
  RequestId,
  ReviewId,
  SessionId,
  ShapingId,
  UnitId,
} from "@livespec/contracts";
import type { Finding, Round } from "@livespec/reviews";
import { sha256Digest, type Receipt, type Unit, type UnitContract } from "@livespec/units";
import { moveTo, unwrap, type StepContext } from "./board-seed-steps.ts";
import type { TimelineSeedPorts } from "./timeline-seed-ports.ts";

export type TimelineContext = StepContext & { ports: TimelineSeedPorts };

const HEAD_SHA = "3f2a9c1d5e7b";

/** Starts the change and walks it to `phaseId`, each step at its own time. */
export async function walkTo(
  ctx: TimelineContext,
  id: ChangeId,
  ...phaseIds: readonly string[]
): Promise<void> {
  for (const phaseId of phaseIds) {
    await ctx.ports.tick();
    await moveTo(ctx, id, phaseId);
  }
}

async function phaseOf(ctx: TimelineContext, id: ChangeId) {
  const { state } = unwrap(await ctx.ports.changes.get(id));
  if (state.stage !== "started") throw new Error(`seed: change ${id} is not started`);
  return state.phase;
}

export async function mainSessionOf(ctx: TimelineContext, id: ChangeId): Promise<SessionId> {
  const main = await ctx.ports.changes.mainSession(id);
  if (main === undefined) throw new Error(`seed: change ${id} has no main session`);
  return main;
}

/** Opens the Define gate of the change; a gate needs evidence, here an earlier request. */
export async function openDefineGate(
  ctx: TimelineContext,
  changeId: ChangeId,
  evidence: RequestId,
): Promise<RequestId> {
  await ctx.ports.tick();
  const phase = await phaseOf(ctx, changeId);
  const opened = await ctx.ports.requests.open({
    projectId: ctx.projectId,
    kind: "define-gate",
    subject: { kind: "change", changeId },
    origin: { phaseId: phase.phaseId, phaseKind: phase.kind, iteration: phase.iteration },
    content: {
      ask: "Approve the spec of the cap?",
      whyNow: "The plan starts from it",
      evidence: [{ kind: "request", id: evidence, version: 1 }],
      ifNotAnswered: { blocking: true, onLater: "The change waits" },
    },
  });
  return unwrap(opened).id;
}

/** Answers the request as the user; its Input is stored when this returns. */
export async function answerRequest(
  { ports }: TimelineContext,
  id: RequestId,
  optionId: string,
): Promise<void> {
  await ports.tick();
  const { contentVersion } = unwrap(await ports.requests.get(id));
  unwrap(await ports.answers.answer(id, { optionId, contentVersion }));
  await ports.runEffects();
}

/** Requests changes on the Shaping's open review as the user; its Input is stored when this returns. */
export async function requestReviewChanges(
  { ports }: TimelineContext,
  id: ShapingId,
  notes: string,
): Promise<void> {
  const { state } = unwrap(await ports.shapings.get(id));
  if (state.stage !== "active" || state.review === undefined) {
    throw new Error(`seed: shaping ${id} is not in review`);
  }
  const { requestId } = state.review;
  const { contentVersion } = unwrap(await ports.requests.get(requestId));
  unwrap(await ports.answers.requestChanges(requestId, { notes, contentVersion }));
  await ports.runEffects();
}

type PlannedUnit = Readonly<{ name: string; files: readonly string[]; depends?: string[] }>;

const contractOf = ({ files, depends = [] }: PlannedUnit): UnitContract => ({
  covers: [],
  scenarios: [],
  files,
  depends,
  verify: `bun test ${files.join(" ")}`,
});

/** Stores a locked plan with the units, without running Verify or git; returns the units by name. */
export async function storePlan(
  { ports, projectId }: TimelineContext,
  changeId: ChangeId,
  planned: readonly PlannedUnit[],
): Promise<ReadonlyMap<string, Unit>> {
  const change = unwrap(await ports.changes.get(changeId));
  const units = planned.map((plannedUnit, position): Unit => {
    const contract = contractOf(plannedUnit);
    const digest = sha256Digest(contract);
    return {
      id: ports.ids.next("unit"),
      changeId,
      name: plannedUnit.name,
      version: 1,
      position,
      contract,
      classification: {
        difficulty: "medium",
        tags: [],
        buildMode: "subagent",
        buildModeBy: "rules",
      },
      digest,
      lockedDigest: digest,
      dropped: false,
      budgetFrom: 0,
    };
  });
  const lock = { at: ports.clock.now(), phaseId: "build", iteration: 1 };
  const plan = {
    changeId,
    projectId,
    changeName: change.name,
    version: 1,
    revision: 1,
    revisedAt: lock.at,
    lock,
  };
  if (!(await ports.units.savePlan(plan, 0))) throw new Error("seed: the plan is already stored");
  await ports.units.putUnits(units);
  return new Map(units.map((unit) => [unit.name, unit]));
}

export function unitNamed(units: ReadonlyMap<string, Unit>, name: string): Unit {
  const unit = units.get(name);
  if (unit === undefined) throw new Error(`seed: no unit ${name}`);
  return unit;
}

type Work = Readonly<{
  /** Position of the start among the unit's receipts, from 1; the finish follows it. */
  seq: number;
  sessionId: SessionId;
}>;

/** Stores the receipt of a started attempt. */
export async function storeStart(
  { ports }: TimelineContext,
  unit: Unit,
  { seq, sessionId }: Work,
): Promise<void> {
  await ports.tick();
  await ports.units.appendReceipt({
    unitId: unit.id,
    seq,
    kind: "start",
    digest: unit.digest,
    sha: HEAD_SHA,
    run: { outcome: "red", exitCode: 1, outputTail: "1 fail" },
    outcome: "red",
    sessionId,
    actor: "agent",
    at: ports.clock.now(),
  });
}

const RED_RUN = {
  outcome: "red",
  exitCode: 1,
  outputTail: "expected 10.0.0.1, received 127.0.0.1\n 1 fail",
} as const;
const GREEN_RUN = { outcome: "green", exitCode: 0, outputTail: " 4 pass\n 0 fail" } as const;

/** Stores the receipt that ends the attempt started at `seq`; a green one is merged. */
export async function storeFinish(
  { ports }: TimelineContext,
  unit: Unit,
  { seq, sessionId }: Work,
  outcome: Receipt["outcome"],
): Promise<void> {
  await ports.tick();
  await ports.units.appendReceipt({
    unitId: unit.id,
    seq: seq + 1,
    kind: "finish",
    digest: unit.digest,
    sha: HEAD_SHA,
    run: outcome === "green" ? GREEN_RUN : RED_RUN,
    outcome,
    ...(outcome === "green" ? { merge: { sha: HEAD_SHA }, changeRun: GREEN_RUN } : {}),
    sessionId,
    actor: "agent",
    at: ports.clock.now(),
  });
}

type ReviewOf = Readonly<{ unitId: UnitId; number: number; reviewerSession: SessionId }>;

/** Stores a completed review round of a unit in the build phase; returns its id. */
export async function storeRound(
  { ports, projectId }: TimelineContext,
  changeId: ChangeId,
  { unitId, number, reviewerSession }: ReviewOf,
): Promise<ReviewId> {
  await ports.tick();
  const openedAt = ports.clock.now();
  await ports.tick();
  const round: Round = {
    id: ports.ids.next("review"),
    projectId,
    changeId,
    phaseId: "build",
    phaseKind: "build",
    iteration: 1,
    subject: { kind: "unit", unitId },
    number,
    reviewerSession,
    advisory: false,
    headSha: HEAD_SHA,
    state: "completed",
    summary: `Review round ${number}`,
    openedAt,
    completedAt: ports.clock.now(),
  };
  await ports.reviews.insertRound(round);
  return round.id;
}

/** Stores a major finding of the round, closed as fixed. */
export async function storeFixedFinding(
  { ports }: TimelineContext,
  changeId: ChangeId,
  roundId: ReviewId,
): Promise<void> {
  const finding: Finding = {
    id: ports.ids.next("finding"),
    roundId,
    changeId,
    severity: "major",
    category: "defect",
    title: "The forwarded header is trusted",
    location: { kind: "file", path: "src/net/client-ip.ts", line: 4 },
    evidence: "Any client can set the header",
    fix: "Read the socket address",
    route: { kind: "fix-here" },
    itemVersion: 2,
    verdicts: [],
    rebuttals: [],
    decisions: [],
    disposition: {
      kind: "fixed",
      reason: "The socket address is used",
      by: "agent",
      at: ports.clock.now().toISOString(),
      evidence: { commit: HEAD_SHA },
    },
  };
  await ports.reviews.insertFindings([finding]);
}

/** Announces the stored units and reviews, as their services would. */
export async function announceWork(
  { ports, projectId }: TimelineContext,
  changeId: ChangeId,
): Promise<void> {
  const base = () => ({
    id: ports.ids.next("event"),
    occurredAt: ports.clock.now(),
    projectId,
  });
  const version = await ports.reviews.bumpVersion(changeId);
  await ports.publish([
    { ...base(), type: "units.changed", payload: { changeId, version: 1 } },
    { ...base(), type: "reviews.changed", payload: { changeId, version } },
  ]);
}

const THREE_USD_OF_TOKENS = 3_000_000;

/** Records 3 USD of build work on the change, at the fixture price of 1 USD per million tokens. */
export async function recordUsage(
  { ports }: TimelineContext,
  projectId: ProjectId,
  changeId: ChangeId,
  modelId: string,
): Promise<void> {
  const recorded = await ports.usage.record({
    id: ports.ids.next("usage-record"),
    at: ports.clock.now(),
    projectId,
    changeId,
    role: "main",
    phaseKind: "build",
    modelId,
    tier: "broad",
    tokens: { input: 0, output: THREE_USD_OF_TOKENS, cacheRead: 0, cacheWrite: 0 },
    durationMs: 1000,
  });
  if (!recorded.ok) throw new Error(recorded.error.message);
}
