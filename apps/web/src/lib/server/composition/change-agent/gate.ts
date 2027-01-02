import type { Resolver } from "@livespec/di";
import type { ChangeRequests } from "@livespec/mcp";
import { ChangesToken } from "../tokens.ts";
import { defineGateOf } from "./define-gate.ts";
import { planGateOf } from "./plan-gate.ts";

/**
 * The gate of the change's current phase: the Plan gate in a phase of kind `plan`, else the
 * Define gate, whose rules refuse every other state.
 */
export function gateOf(r: Resolver): ChangeRequests["gate"] {
  return async (by, gate) => {
    const found = await r.resolve(ChangesToken).phaseGate(by.changeId);
    const request = found.ok && found.value.phase.kind === "plan" ? planGateOf(r) : defineGateOf(r);
    return request(by, gate);
  };
}
