import { idOf } from "@livespec/contracts";
import type { Attempt } from "../../src/domain/attempt.ts";
import { NEW_COUNTERS, type Build } from "../../src/domain/build.ts";
import type {
  LoopChange,
  LoopFinding,
  LoopReceipt,
  LoopRound,
  LoopSession,
  LoopUnit,
} from "../../src/domain/facts.ts";
import type { ReviewDispatch } from "../../src/domain/review-dispatch.ts";

export const PROJECT = idOf("project", "prj-1");
export const CHANGE = idOf("change", "chg-1");
export const UNIT = idOf("unit", "u-1");
export const SESSION = idOf("session", "s-1");
export const MAIN = idOf("session", "s-main");
export const ROUND = idOf("review", "rev-1");
export const FINDING = idOf("finding", "f-1");
export const AT = new Date("2026-12-25T10:00:00Z");
export const MODEL = { agentId: idOf("agent", "pi"), modelId: "m1" };

export const loopChange = (patch: Partial<LoopChange> = {}): LoopChange => ({
  id: CHANGE,
  projectId: PROJECT,
  name: "login",
  stage: "started",
  paused: false,
  phase: { id: "build", kind: "build", iteration: 1 },
  mainSession: MAIN,
  ...patch,
});

export const loopReceipt = (patch: Partial<LoopReceipt> = {}): LoopReceipt => ({
  seq: 1,
  kind: "finish",
  digest: "d1",
  sha: "abc1",
  outcome: "red",
  run: { outcome: "red", outputTail: "1 failing" },
  ...patch,
});

export const loopUnit = (patch: Partial<LoopUnit> = {}): LoopUnit => ({
  id: UNIT,
  name: "form",
  position: 0,
  digest: "d1",
  dropped: false,
  buildMode: "subagent",
  difficulty: "medium",
  tags: ["frontend"],
  files: ["src/form.ts"],
  verify: "bun test form",
  requirements: [
    {
      name: "Login form",
      text: "The form SHALL reject an empty password.",
      scenarios: [{ name: "Empty password", text: "WHEN empty THEN rejected" }],
    },
  ],
  status: "ready",
  depsDone: true,
  roundsUsed: 0,
  budget: 5,
  budgetFrom: 0,
  receipts: [],
  ...patch,
});

export const loopSession = (patch: Partial<LoopSession> = {}): LoopSession => ({
  id: SESSION,
  state: "idle",
  model: MODEL,
  tier: "broad",
  effort: "high",
  ...patch,
});

export const attemptOf = (patch: Partial<Attempt> = {}): Attempt => ({
  unitId: UNIT,
  changeId: CHANGE,
  budgetFrom: 0,
  round: 1,
  sessionId: SESSION,
  taskId: `unit:${UNIT}:${SESSION}`,
  openedAt: AT,
  ...patch,
});

export const buildOf = (patch: Partial<Build> = {}): Build => ({
  unitId: UNIT,
  changeId: CHANGE,
  projectId: PROJECT,
  run: 1,
  budgetFrom: 0,
  digest: "d1",
  dispatchedAt: AT,
  state: { kind: "starting", round: 1, counters: NEW_COUNTERS },
  settled: false,
  ...patch,
});

export const loopFinding = (patch: Partial<LoopFinding> = {}): LoopFinding => ({
  id: FINDING,
  title: "Password is logged",
  severity: "major",
  location: "src/form.ts:12",
  evidence: "console.log(password)",
  fix: "remove the log",
  open: true,
  verdicts: [],
  ...patch,
});

export const loopRound = (patch: Partial<LoopRound> = {}): LoopRound => ({
  id: ROUND,
  phaseId: "review",
  subject: { kind: "change" },
  number: 1,
  reviewerSession: SESSION,
  headSha: "abc1",
  state: "completed",
  findings: [],
  ...patch,
});

export const reviewOf = (patch: Partial<ReviewDispatch> = {}): ReviewDispatch => ({
  sessionId: SESSION,
  taskId: `review:${SESSION}`,
  changeId: CHANGE,
  projectId: PROJECT,
  phaseId: "review",
  iteration: 1,
  openedAt: AT,
  work: { kind: "reviewer", subject: { kind: "change" } },
  state: { kind: "opening" },
  ...patch,
});
