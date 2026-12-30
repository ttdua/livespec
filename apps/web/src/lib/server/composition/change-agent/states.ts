import type { Change, ChangesService } from "@livespec/changes";
import type { ChangeId } from "@livespec/contracts";
import type { Resolver } from "@livespec/di";
import type { ChangeStates, ChangeToolState } from "@livespec/mcp";
import type { RequestsService } from "@livespec/requests";
import { ChangesToken, RequestsToken } from "../tokens.ts";

/** The reads behind a change's state. */
export type StateSources = {
  readonly changes: Pick<ChangesService, "get" | "phaseGate">;
  readonly requests: Pick<RequestsService, "gateState">;
};

async function startedState(
  { changes, requests }: StateSources,
  id: ChangeId,
  { paused, phase }: Extract<Change["state"], { stage: "started" }>,
): Promise<ChangeToolState> {
  const found = await changes.phaseGate(id);
  if (!found.ok && found.error.code === "change-closed") return { stage: "closed" };
  if (!found.ok) throw new Error(`gate of change ${id} unreadable: ${found.error.code}`);
  const gate = await requests.gateState(id, phase.phaseId, phase.iteration);
  return {
    stage: "started",
    paused,
    phase: {
      id: phase.phaseId,
      kind: phase.kind,
      iteration: phase.iteration,
      gate: found.value.gate,
    },
    gateApproved: gate.state === "approved",
  };
}

/**
 * What the state checks read about a change. A change that closes during the read reads as
 * `closed`. Throws when the gate of a started change cannot be read, as with a pinned pack that
 * is not installed.
 */
export async function readChangeState(
  sources: StateSources,
  id: ChangeId,
): Promise<ChangeToolState | undefined> {
  const found = await sources.changes.get(id);
  if (!found.ok) return undefined;
  const { state } = found.value;
  return state.stage === "started" ? startedState(sources, id, state) : { stage: state.stage };
}

/** `readChangeState` over the app's services, resolved at each call. */
export function changeStatesOf(r: Resolver): ChangeStates {
  return {
    read: (id) =>
      readChangeState({ changes: r.resolve(ChangesToken), requests: r.resolve(RequestsToken) }, id),
  };
}
