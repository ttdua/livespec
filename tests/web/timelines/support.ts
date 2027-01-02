import type { Change, ChangeState, TimelineStep } from "@livespec/changes";
import { idOf, type PhaseKind } from "@livespec/contracts";
import type { Attempt } from "@livespec/fix-loop";
import type { RequestRow } from "@livespec/requests";
import type { RoundView } from "@livespec/reviews";
import type { Survey } from "@livespec/scouts";
import type { ShapingDetail, ShapingStep } from "@livespec/shapings";
import type { Receipt, UnitView, VerifyResult } from "@livespec/units";
import type {
  ChangeFacts,
  SessionFacts,
} from "../../../apps/web/src/lib/features/timelines/domain/types.ts";

const T0 = Date.UTC(2026, 0, 1, 12);
export const at = (minute: number): Date => new Date(T0 + minute * 60_000);

export const changeId = idOf("change", "per-ip-cap");
const projectId = idOf("project", "p1");
const pin = { packId: "bundled", versionId: "v1", number: 1 };

export const KIND_OF: Readonly<Record<string, PhaseKind>> = {
  define: "specify",
  plan: "plan",
  build: "build",
  review: "review",
  ship: "ship",
};

type Extra = Partial<Omit<TimelineStep, "changeId" | "seq" | "kind">>;
export type StepSpec = readonly [TimelineStep["kind"], Extra?];

/** Steps numbered from 1, one per minute from minute 1. */
export const stepsOf = (...specs: readonly StepSpec[]): readonly TimelineStep[] =>
  specs.map(([kind, extra], i) => ({
    changeId,
    seq: i + 1,
    kind,
    at: at(i + 1),
    actor: "agent" as const,
    ...extra,
  }));

const phase = (phaseId: string, iteration: number) => ({
  phaseId,
  iteration,
  phaseKind: KIND_OF[phaseId] ?? ("build" as const),
});

export const enter = (phaseId: string, iteration = 1): StepSpec => [
  "phase-entered",
  phase(phaseId, iteration),
];

export const back = (phaseId: string, iteration: number, reason: string): StepSpec => [
  "phase-returned",
  { ...phase(phaseId, iteration), reason },
];

export const started = (phaseId: string, iteration = 1, paused = false): ChangeState => ({
  stage: "started",
  pin,
  phase: { phaseId, kind: KIND_OF[phaseId] ?? "build", iteration },
  paused,
  mainSessionOpened: false,
  startedAt: at(0),
  changeIterations: 0,
  leftPlan: false,
  phaseIterations: {},
});

export const merged: ChangeState = {
  stage: "closed",
  outcome: { kind: "merged", sha: "0123456789abcdef" },
  closedAt: at(90),
};
export const abandoned: ChangeState = {
  stage: "closed",
  outcome: { kind: "abandoned" },
  closedAt: at(90),
};

export const changeOf = (state: ChangeState, over: Partial<Change> = {}): Change => ({
  id: changeId,
  projectId,
  name: "per-ip-cap",
  createdAt: at(0),
  priority: "normal",
  dependsOn: [],
  context: { summary: "Cap requests per IP", references: [], notes: [] },
  version: 1,
  state,
  ...over,
});

export const factsOf = (
  state: ChangeState,
  steps: readonly TimelineStep[],
  over: Partial<{
    change: Partial<Change>;
    units: readonly UnitView[];
    rounds: readonly RoundView[];
    requests: readonly RequestRow[];
    attempts: ChangeFacts["attempts"];
    sessions: ChangeFacts["sessions"];
  }> = {},
): ChangeFacts => ({
  change: changeOf(state, over.change),
  steps,
  units: { plan: undefined, budget: 3, units: over.units ?? [], coverage: [], gaps: [] },
  rounds: over.rounds ?? [],
  requests: over.requests ?? [],
  attempts: over.attempts ?? [],
  sessions: over.sessions ?? [],
});

/** A session the fix loop used for unit `u1`. */
export const attemptOf = (
  session: string,
  minute: number,
): Pick<Attempt, "unitId" | "sessionId" | "taskId" | "openedAt"> => ({
  unitId: idOf("unit", "u1"),
  sessionId: idOf("session", session),
  taskId: `task-of-${session}`,
  openedAt: at(minute),
});

export const run = (outcome: VerifyResult["outcome"], outputTail = ""): VerifyResult => ({
  outcome,
  exitCode: outcome === "green" ? 0 : 1,
  outputTail,
});

export const receipt = (
  kind: Receipt["kind"],
  seq: number,
  minute: number,
  over: Partial<Receipt> = {},
): Receipt => ({
  unitId: idOf("unit", "u1"),
  seq,
  kind,
  digest: "d1",
  sha: `sha${seq}`,
  run: run(over.outcome ?? "red"),
  outcome: "red",
  actor: "agent",
  at: at(minute),
  ...over,
});

export const unitOf = (
  id: string,
  name: string,
  over: Partial<Omit<UnitView, "contract">> & { contract?: Partial<UnitView["contract"]> } = {},
): UnitView => ({
  id: idOf("unit", id),
  changeId,
  name,
  version: 1,
  position: 1,
  classification: { difficulty: "low", tags: [], buildMode: "subagent", buildModeBy: "rules" },
  digest: "d1",
  dropped: false,
  budgetFrom: 0,
  status: "ready",
  reasons: [],
  round: 0,
  budget: 3,
  receipts: [],
  baseRun: { state: "missing" },
  ...over,
  contract: {
    covers: [],
    scenarios: [],
    files: [],
    depends: [],
    verify: "bun test",
    ...over.contract,
  },
});

export const roundOf = (id: string, minute: number, over: Partial<RoundView> = {}): RoundView => ({
  id: idOf("review", id),
  projectId,
  changeId,
  phaseId: "build",
  phaseKind: "build",
  iteration: 1,
  subject: { kind: "change" },
  number: 1,
  reviewerSession: idOf("session", `s-${id}`),
  advisory: false,
  headSha: "feedbeef",
  state: "completed",
  openedAt: at(minute),
  findings: [],
  ...over,
});

export const unitSubject = (id: string): RoundView["subject"] => ({
  kind: "unit",
  unitId: idOf("unit", id),
});

type FindingView = RoundView["findings"][number];

export const findingOf = (
  id: string,
  over: Partial<Pick<FindingView, "title" | "severity" | "disposition">> = {},
): FindingView => ({
  id: idOf("finding", id),
  roundId: idOf("review", "r1"),
  changeId,
  severity: "major",
  category: "defect",
  title: "Cap is off by one",
  location: { kind: "file", path: "a.ts" },
  evidence: "e",
  fix: "f",
  route: { kind: "fix-here" },
  itemVersion: 1,
  verdicts: [],
  rebuttals: [],
  decisions: [],
  disputed: false,
  ...over,
});

export const fixed: NonNullable<FindingView["disposition"]> = {
  kind: "fixed",
  reason: "done",
  by: "agent",
  at: "2026-01-01T12:00:00.000Z",
  evidence: { commit: "abc" },
};

export const requestOf = (
  id: string,
  minute: number,
  over: Partial<RequestRow> = {},
): RequestRow => ({
  id: idOf("request", id),
  kind: "question",
  subject: { kind: "change", changeId },
  origin: {},
  ask: "Which address?",
  whyNow: "The cap needs it",
  blocking: true,
  state: "open",
  awaitingRevision: false,
  round: 1,
  openedAt: at(minute),
  ...over,
});

export const inPhase = (phaseId: string, iteration = 1): RequestRow["origin"] =>
  phase(phaseId, iteration);

export const sessionOf = (id: string, over: Partial<SessionFacts> = {}): SessionFacts => ({
  id: idOf("session", id),
  role: "main",
  state: "idle",
  held: false,
  current: true,
  taskId: `task-of-${id}`,
  createdAt: at(1),
  ...over,
});

/** The survey of the scout session `sessionOf(id)`. */
export const surveyOf = (id: string, task: string): Survey => ({
  id: idOf("session", id),
  taskId: `task-of-${id}`,
  projectId: idOf("project", "p1"),
  subject: { kind: "change", changeId: idOf("change", "per-ip-cap") },
  dispatcher: idOf("session", "m"),
  task,
  findings: [],
  state: { kind: "open" },
  version: 1,
  openedAt: at(1),
});

export const shapingId = idOf("shaping", "sh1");

export const shapingOf = (over: Partial<ShapingDetail> = {}): ShapingDetail => ({
  id: shapingId,
  projectId,
  title: "Rate limits",
  openedAt: at(0),
  updatedAt: at(0),
  pin,
  round: 1,
  state: { stage: "active", activatedAt: at(0) },
  version: 1,
  sources: [],
  related: [],
  findings: [],
  status: "investigating",
  referenceVersion: 1,
  ...over,
});

export type ShapingSpec = readonly [ShapingStep["kind"], Partial<ShapingStep>?];

export const shapingSteps = (...specs: readonly ShapingSpec[]): readonly ShapingStep[] =>
  specs.map(([kind, extra], i) => ({
    shapingId,
    seq: i + 1,
    kind,
    at: at(i + 1),
    actor: "agent" as const,
    round: 1,
    ...extra,
  }));
