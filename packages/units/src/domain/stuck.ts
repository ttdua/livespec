import { ok, type RequestId, type UnitId } from "@livespec/contracts";
import { bump, decision, noChange, type Decided } from "./decision.ts";
import type { Unit, UnitPlan } from "./unit.ts";

/** Idempotency key of a unit's Stuck request: one per unit and budget. */
export const stuckKey = (unit: Pick<Unit, "id" | "budgetFrom">): string =>
  `stuck:${unit.id}:${unit.budgetFrom}`;

/**
 * Stores a raised Stuck request id on its unit, unless the unit's budget moved on since the
 * raise (`budgetFrom` differs) or the id is already stored.
 */
export function decideStuckStored(
  plan: UnitPlan | undefined,
  units: readonly Unit[],
  raised: { readonly unitId: UnitId; readonly budgetFrom: number; readonly requestId: RequestId },
): Decided {
  const unit = units.find((u) => u.id === raised.unitId);
  if (!plan || !unit) return noChange();
  if (unit.budgetFrom !== raised.budgetFrom || unit.stuckRequestId === raised.requestId) {
    return noChange();
  }
  const stored: Unit = { ...unit, stuckRequestId: raised.requestId };
  return ok(decision({ plan: bump(plan), units: [stored] }));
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
