import { ok, type RequestId } from "@livespec/contracts";
import { bump, decision, noChange, type Decided } from "./decision.ts";
import type { Unit, UnitPlan, UnitStatusView } from "./unit.ts";

/** Idempotency key of a unit's Stuck request: one per unit and budget. */
export const stuckKey = (unit: Pick<Unit, "id" | "budgetFrom">): string =>
  `stuck:${unit.id}:${unit.budgetFrom}`;

/** The write of a stuck unit that has no Stuck request yet; nothing for any other unit. */
export function decideMissingStuck(
  plan: UnitPlan | undefined,
  unit: Unit | undefined,
  status: UnitStatusView | undefined,
): Decided {
  if (!plan || !unit || unit.dropped || unit.stuckRequestId !== undefined) return noChange();
  if (status?.status !== "stuck") return noChange();
  return ok(decision({ plan: bump(plan), stuck: { unitId: unit.id, rounds: status.budget } }));
}

/** A unit without its Stuck request: a restarted budget raises a new one. */
export const withoutStuck = ({ stuckRequestId: _id, ...rest }: Unit): Unit => rest;

/**
 * A Stuck request answered `continue`: the budget restarts after the latest finish and the
 * request id is cleared. Nothing changes when the unit is no longer stuck or the answer is for
 * another request.
 */
export function decideContinue(
  plan: UnitPlan | undefined,
  unit: Unit,
  answer: { readonly requestId: RequestId; readonly stuck: boolean; readonly latestFinish: number },
): Decided {
  if (!plan || !answer.stuck || unit.stuckRequestId !== answer.requestId) return noChange();
  const restarted: Unit = { ...withoutStuck(unit), budgetFrom: answer.latestFinish };
  return ok(decision({ plan: bump(plan), units: [restarted] }));
}
