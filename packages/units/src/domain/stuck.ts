import { ok, type RequestId, type UnitId } from "@livespec/contracts";
import { bump, decision, noChange, type Decided } from "./decision.ts";
import type { Unit, UnitPlan, UnitStatusView } from "./unit.ts";

/** Idempotency key of a unit's Stuck request, new for every plan version that raises one. */
export const stuckKey = (unitId: UnitId, planVersion: number): string =>
  `stuck:${unitId}:v${planVersion}`;

/**
 * The write that ends a unit's stuck episode: a unit that holds a Stuck request and is no longer
 * stuck or is dropped gives up the request id; nothing for any other unit.
 */
export function decideEpisodeEnd(
  plan: UnitPlan | undefined,
  unit: Unit | undefined,
  status: UnitStatusView | undefined,
): Decided {
  if (!plan || !unit || unit.stuckRequestId === undefined) return noChange();
  if (!unit.dropped && (status === undefined || status.status === "stuck")) return noChange();
  return ok(decision({ plan: bump(plan), units: [withoutStuck(unit)] }));
}

/**
 * The Stuck requests that units of `before` no longer hold in `after`, each with the reason to
 * withdraw it. A unit absent from `after` is unchanged.
 */
export function detachedRequests(
  before: readonly Unit[],
  after: readonly Unit[],
): readonly { readonly requestId: RequestId; readonly reason: string }[] {
  const now = new Map(after.map((u) => [u.id, u]));
  return before.flatMap(({ id, stuckRequestId }) => {
    const unit = now.get(id);
    if (stuckRequestId === undefined || !unit || unit.stuckRequestId === stuckRequestId) return [];
    const reason = unit.dropped ? "the unit was dropped" : "the unit is no longer stuck";
    return [{ requestId: stuckRequestId, reason }];
  });
}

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

/** A unit without its Stuck request: the next stuck episode raises a new one. */
export const withoutStuck = ({ stuckRequestId: _id, ...rest }: Unit): Unit => rest;

/**
 * A Stuck request answered `continue`: the request id is cleared, and the budget of a unit still
 * stuck restarts after the latest finish. Nothing changes when the answer is for another request.
 */
export function decideContinue(
  plan: UnitPlan | undefined,
  unit: Unit,
  answer: { readonly requestId: RequestId; readonly stuck: boolean; readonly latestFinish: number },
): Decided {
  if (!plan || unit.stuckRequestId !== answer.requestId) return noChange();
  const detached = withoutStuck(unit);
  const next = answer.stuck ? { ...detached, budgetFrom: answer.latestFinish } : detached;
  return ok(decision({ plan: bump(plan), units: [next] }));
}
