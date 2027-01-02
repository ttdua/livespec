import type { ChangesService } from "@livespec/changes";
import { domainError, err, ok } from "@livespec/contracts";
import type { Resolver } from "@livespec/di";
import type { ChangeCaller, ChangeRequests, GateArg } from "@livespec/mcp";
import type { Reference } from "@livespec/references";
import type { RequestsService } from "@livespec/requests";
import type { PlanGatePreparation, UnitsService } from "@livespec/units";
import { ChangesToken, RequestsToken, UnitsToken } from "../tokens.ts";
import { unitPlanReference } from "./draft-references.ts";
import { keptInPhase, openOrRevise } from "./gate-evidence.ts";

/** What requesting the Plan gate reads and writes. */
export type PlanGateServices = {
  readonly changes: Pick<ChangesService, "get" | "phaseGate">;
  readonly units: Pick<UnitsService, "preparePlanGate">;
  readonly requests: Pick<RequestsService, "gateState" | "open" | "revise">;
};

/** The change in the plan phase whose gate can be asked for; refused before any base run. */
async function askable({ changes, requests }: PlanGateServices, { changeId }: ChangeCaller) {
  const change = await changes.get(changeId);
  if (!change.ok) return change;
  const phaseGate = await changes.phaseGate(changeId);
  if (!phaseGate.ok) return phaseGate;
  const { gate, phase } = phaseGate.value;
  if (change.value.state.stage === "started" && change.value.state.paused) {
    return err(domainError("change-paused", "the change is paused"));
  }
  if (phase.kind !== "plan") {
    return err(domainError("phase-changed", "the change is not in a plan phase"));
  }
  if (gate === "self") return err(domainError("no-gate", "this phase has no gate"));
  const state = await requests.gateState(changeId, phase.phaseId, phase.iteration);
  if (state.state === "approved") {
    return err(domainError("gate-approved", "the gate of this iteration is approved"));
  }
  return ok({ change: change.value, phase, state });
}

/** The stored plan, then each of its units in plan order. */
function citedBy({ plan, units }: PlanGatePreparation): readonly Reference[] {
  if (plan === undefined) return [];
  return [
    unitPlanReference(plan.changeId, plan.revision),
    ...units
      .filter((unit) => !unit.dropped)
      .map(({ id, version }): Reference => ({ kind: "unit", id, version })),
  ];
}

/**
 * Opens the Plan gate of the change's current phase iteration, or revises the open one as the
 * calling session. The change, the plan and its units are cited before the caller's evidence.
 * Refused with `plan-not-ready`, whose details hold every failing issue and whether a message
 * about the base runs follows.
 */
export async function requestPlanGate(services: PlanGateServices, by: ChangeCaller, gate: GateArg) {
  const asked = await askable(services, by);
  if (!asked.ok) return asked;
  const preparation = await services.units.preparePlanGate(by.changeId);
  const { failing: issues, reportFollows: messageFollows } = preparation;
  if (issues.length > 0) {
    return err(
      domainError("plan-not-ready", "the plan is not ready for its gate", {
        issues,
        messageFollows,
      }),
    );
  }
  return openOrRevise(services.requests, {
    kind: "plan-gate",
    ...asked.value,
    asker: by.sessionId,
    gate,
    own: citedBy(preparation),
  });
}

/** `requestPlanGate` over the app's services, resolved at each call. */
export function planGateOf(r: Resolver): ChangeRequests["gate"] {
  return async (by, gate) => {
    const services = {
      changes: r.resolve(ChangesToken),
      units: r.resolve(UnitsToken),
      requests: r.resolve(RequestsToken),
    };
    const requested = await requestPlanGate(services, by, gate);
    return requested.ok ? keptInPhase(services, by.changeId, requested.value) : requested;
  };
}
