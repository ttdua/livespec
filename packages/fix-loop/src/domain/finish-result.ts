import type { UnitStatus } from "@livespec/contracts";
import { MAX_SENT_BACK, type HaltReason } from "./build.ts";
import type { LoopReceipt, LoopUnit } from "./facts.ts";

export type AfterFinish = "green" | "stuck" | "next-round" | "verify-cannot-run";

/** What a recorded finish receipt leads to. */
export function afterFinish(i: {
  readonly receipt: LoopReceipt;
  readonly unitStatus: UnitStatus;
}): AfterFinish {
  if (i.receipt.outcome === "green") return "green";
  if (i.unitStatus === "stuck") return "stuck";
  return i.receipt.changeRun?.outcome === "cannot-run" ? "verify-cannot-run" : "next-round";
}

export type RefusedFinish =
  "send-back" | "wait" | "keep" | { readonly stop: "unit-changed" } | { readonly halt: HaltReason };

/** What a refused finish leads to; `sentBack` counts the earlier send-backs of the round. */
export function refusedFinish(i: {
  readonly code: string;
  readonly unitClean: boolean;
  readonly sentBack: number;
}): RefusedFinish {
  const fixable =
    i.code === "no-commits" ||
    i.code === "missing-trailer" ||
    (i.code === "dirty-worktree" && !i.unitClean);
  if (fixable) return i.sentBack < MAX_SENT_BACK ? "send-back" : { halt: "finish-refused" };
  if (i.code === "change-paused") return "wait";
  if (i.code === "cancelled") return "keep";
  if (i.code === "unit-changed") return { stop: "unit-changed" };
  return { halt: i.code };
}

/** Whether a round only has to repeat the evidence of the latest finish, without an implementer. */
export function evidenceOnly(unit: LoopUnit): boolean {
  const last = latestFinish(unit);
  return (
    last !== undefined &&
    last.digest === unit.digest &&
    last.run.outcome === "green" &&
    last.merge !== undefined &&
    "sha" in last.merge &&
    last.changeRun?.outcome === "cannot-run"
  );
}

const latestFinish = (unit: LoopUnit): LoopReceipt | undefined =>
  unit.receipts.findLast((r) => r.kind === "finish");

export type LatestFailure =
  | { readonly kind: "output"; readonly text: string }
  | { readonly kind: "conflict"; readonly paths: readonly string[] };

/** Why the latest finish was red; `undefined` without a finish or after a green one. */
export function latestFailure(unit: LoopUnit): LatestFailure | undefined {
  const last = latestFinish(unit);
  if (last === undefined || last.outcome === "green") return undefined;
  if (last.merge !== undefined && "conflict" in last.merge) {
    return { kind: "conflict", paths: last.merge.conflict };
  }
  const failed = last.run.outcome === "green" ? (last.changeRun ?? last.run) : last.run;
  const text = failed.outputTail === "" ? (failed.reason ?? "") : failed.outputTail;
  return { kind: "output", text };
}

/** Whether the unit's latest finish is green and was recorded for its current contract. */
export function isBuiltForContract(unit: LoopUnit): boolean {
  return isBuilt(unit) && latestFinish(unit)?.digest === unit.digest;
}

/** Whether the unit's latest finish is green. */
export const isBuilt = (unit: LoopUnit): boolean =>
  unit.receipts.findLast((r) => r.kind === "finish")?.outcome === "green";
