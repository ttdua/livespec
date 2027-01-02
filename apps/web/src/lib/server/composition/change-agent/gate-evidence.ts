import type { Change, ChangesService, PhasePosition } from "@livespec/changes";
import { domainError, err, ok, type ChangeId, type SessionId } from "@livespec/contracts";
import type { GateArg } from "@livespec/mcp";
import type { Reference } from "@livespec/references";
import type { GateState, Request, RequestsService } from "@livespec/requests";

/** The change, then the gate's own references, then the caller's, each item once. */
function evidenceOf(
  change: Change,
  own: readonly Reference[],
  cited: readonly Reference[],
): readonly Reference[] {
  const self: Reference = { kind: "change", id: change.id, version: change.version };
  const byItem = new Map<string, Reference>();
  for (const ref of [self, ...own, ...cited]) {
    const item = `${ref.kind}/${ref.id}`;
    if (!byItem.has(item)) byItem.set(item, ref);
  }
  return [...byItem.values()];
}

export type GateOfPhase = Readonly<{
  kind: "define-gate" | "plan-gate";
  change: Change;
  phase: PhasePosition;
  /** Where the request of this phase iteration's gate stands. */
  state: GateState;
  asker: SessionId;
  gate: GateArg;
  /** What the gate itself cites besides the change. */
  own: readonly Reference[];
}>;

/** Opens the blocking gate of the phase iteration, or revises the open one as the asker. */
export function openOrRevise(
  requests: Pick<RequestsService, "open" | "revise">,
  { kind, change, phase, state, asker, gate, own }: GateOfPhase,
) {
  const content = {
    ask: gate.ask,
    whyNow: gate.whyNow,
    evidence: evidenceOf(change, own, gate.evidence),
    briefing: gate.claims,
    ifNotAnswered: { blocking: true, onLater: gate.ifLater },
  };
  return state.state === "none"
    ? requests.open({
        projectId: change.projectId,
        kind,
        subject: { kind: "change", changeId: change.id },
        origin: { phaseId: phase.phaseId, phaseKind: phase.kind, iteration: phase.iteration },
        asker,
        content,
      })
    : requests.revise(state.requestId, content, { sessionId: asker });
}

export type GateKeepers = Readonly<{
  changes: Pick<ChangesService, "get">;
  requests: Pick<RequestsService, "withdraw">;
}>;

/**
 * The answer for a gate just opened or revised. A change that is no longer in the phase iteration
 * of the gate has it withdrawn again and fails with `phase-changed`.
 */
export async function keptInPhase(
  { changes, requests }: GateKeepers,
  changeId: ChangeId,
  { id, round, origin }: Request,
) {
  const found = await changes.get(changeId);
  const state = found.ok ? found.value.state : undefined;
  if (
    state?.stage === "started" &&
    state.phase.phaseId === origin.phaseId &&
    state.phase.iteration === origin.iteration
  ) {
    return ok({ requestId: id, round });
  }
  await requests.withdraw(id, "the change left the phase of the gate");
  return err(
    domainError("phase-changed", "the change left the phase while its gate was requested"),
  );
}
