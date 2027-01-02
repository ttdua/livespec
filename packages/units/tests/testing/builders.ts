import { idOf, type DocId, type UnitId } from "@livespec/contracts";
import type { ChangeInfo } from "../../src/domain/facts.ts";
import type { Receipt, Unit, UnitContract, UnitPlan, VerifyResult } from "../../src/domain/unit.ts";

export const REQ_A: DocId = idOf("doc", "req-a");
export const REQ_B: DocId = idOf("doc", "req-b");

/** Requirements known to the change's spec, with their scenario names. */
export const knownSpec = (): ReadonlyMap<DocId, readonly string[]> =>
  new Map([
    [REQ_A, ["ok", "expired"]],
    [REQ_B, ["empty"]],
  ]);

export const contractOf = (patch: Partial<UnitContract> = {}): UnitContract => ({
  covers: [REQ_A],
  scenarios: [{ requirementId: REQ_A, name: "ok" }],
  files: ["src/a.ts"],
  depends: [],
  verify: "bun test src/a.test.ts",
  ...patch,
});

export const rawUnit = (
  name: string,
  patch: Record<string, unknown> = {},
): Record<string, unknown> => ({
  name,
  difficulty: "low",
  covers: [REQ_A],
  scenarios: [{ requirementId: REQ_A, name: "ok" }],
  files: ["src/a.ts"],
  depends: [],
  verify: "bun test src/a.test.ts",
  ...patch,
});

export const CHANGE = idOf("change", "chg-1");
export const PROJECT = idOf("project", "prj-1");
export const unitId = (n: string): UnitId => idOf("unit", n);
export const verifyRun = (
  outcome: VerifyResult["outcome"],
  patch: Partial<VerifyResult> = {},
): VerifyResult => ({ runId: idOf("verify-run", "run-1"), outcome, outputTail: "", ...patch });

export const changeInfo = (patch: Partial<ChangeInfo> = {}): ChangeInfo => ({
  projectId: PROJECT,
  name: "add-login",
  stage: "started",
  paused: false,
  phase: { id: "plan", kind: "plan", iteration: 1, checks: [] },
  pastPlan: false,
  ...patch,
});

export const unitOf = (name: string, patch: Partial<Unit> = {}): Unit => ({
  id: unitId(`u-${name}`),
  changeId: CHANGE,
  name,
  version: 1,
  position: 0,
  contract: contractOf(),
  classification: { difficulty: "low", tags: [], buildMode: "inline", buildModeBy: "rules" },
  digest: `d-${name}`,
  dropped: false,
  budgetFrom: 0,
  ...patch,
});

export const planOf = (patch: Partial<UnitPlan> = {}): UnitPlan => ({
  changeId: CHANGE,
  projectId: PROJECT,
  changeName: "add-login",
  version: 1,
  revision: 1,
  revisedAt: new Date(0),
  baseSha: "base1",
  ...patch,
});

export const receiptOf = (unit: Unit, patch: Partial<Receipt> = {}): Receipt => ({
  unitId: unit.id,
  seq: 1,
  kind: "start",
  digest: unit.digest,
  sha: "sha0",
  run: verifyRun("red"),
  outcome: "red",
  actor: "agent",
  at: new Date(0),
  ...patch,
});
