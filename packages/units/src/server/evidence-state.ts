import type { SessionId } from "@livespec/contracts";
import type { Ctx, UnitState } from "../domain/evidence.ts";
import { deriveStatuses } from "../domain/status.ts";
import type { UnitsServiceDeps } from "./deps.ts";
import type { EffectFacts, EffectState } from "./run-command.ts";

/** The context of a start or finish call. */
export type EvidenceContext = { readonly sessionId?: SessionId; readonly signal?: AbortSignal };

/** The unit's view for start and finish decisions: its receipts, status and dependencies. */
export function unitStateOf(state: EffectState, facts: EffectFacts): UnitState {
  const { plan, unit } = state;
  const base = { change: facts.change, plan, unit };
  if (!unit) return { ...base, receipts: [], status: undefined, depsDone: false };
  const statuses = deriveStatuses(state.units, state.receipts, {
    locked: plan?.lock !== undefined,
    budget: facts.budget,
    reviews: facts.reviews,
  });
  const byName = new Map(state.units.map((u) => [u.name, u]));
  const depsDone = unit.contract.depends.every((name) => {
    const dep = byName.get(name);
    return dep !== undefined && statuses.get(dep.id)?.status === "done";
  });
  const review = facts.reviews.get(unit.id);
  return {
    ...base,
    ...(review ? { review } : {}),
    receipts: state.receipts.filter((r) => r.unitId === unit.id),
    status: statuses.get(unit.id),
    depsDone,
  };
}

/**
 * The decision context. The service contract carries no actor: a call with a session is the
 * agent's, one without is the application's.
 */
export function ctxOf(deps: UnitsServiceDeps, ctx: EvidenceContext): Ctx {
  return {
    now: deps.clock.now(),
    eventId: () => deps.ids.next("event"),
    actor: ctx.sessionId === undefined ? "application" : "agent",
    ...(ctx.sessionId === undefined ? {} : { sessionId: ctx.sessionId }),
  };
}
