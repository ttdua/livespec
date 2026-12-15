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
