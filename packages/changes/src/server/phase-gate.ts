import { domainError, err, ok, type ChangeId } from "@livespec/contracts";
import { requireStarted } from "../domain/decision.ts";
import { gateRequired } from "../domain/exit-issues.ts";
import type { PhaseGate } from "./changes-service.ts";
import { readRepo, type ChangesServiceDeps } from "./deps.ts";
import { pinnedFlow, projectRules } from "./gather-exit-facts.ts";
import { notFound, type ChangeResult } from "./run-command.ts";

/** Reads only the flow, the project rules, the delta and the escalation of the gate. */
export async function phaseGate(
  deps: ChangesServiceDeps,
  id: ChangeId,
): Promise<ChangeResult<PhaseGate>> {
  const change = await readRepo(deps).get(id);
  if (change === undefined) return notFound(id);
  const started = requireStarted(change);
  if (!started.ok) return started;
  const { pin, phase } = started.value;
  const flow = await pinnedFlow(deps, pin.versionId);
  if (!flow.ok) return flow;
  const current = flow.value.phases.find((p) => p.id === phase.phaseId);
  if (current === undefined) {
    return err(domainError("pack-not-installed", "the current phase is not in the pinned flow"));
  }
  const rules = await projectRules(deps, change);
  if (!rules.ok) return rules;
  const required = gateRequired(current, {
    hasDelta: await deps.deltas.has(change.id),
    escalated: await deps.gates.escalated(change.id, phase.phaseId, phase.iteration),
    planGate: rules.value.planGate,
  });
  return ok({ phase, gate: current.gate, required });
}
