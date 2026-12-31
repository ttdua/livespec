import type { Change, ChangeErrorCode, ChangesService, PhaseGate } from "@livespec/changes";
import { ok, type Async, type ChangeId } from "@livespec/contracts";
import type { Resolver } from "@livespec/di";
import type { ChangeStates, ChangeToolState } from "@livespec/mcp";
import type { GateState, RequestsService } from "@livespec/requests";
import { ChangesToken, RequestsToken } from "../tokens.ts";

/** The reads behind a change's state. */
export type StateSources = {
  readonly changes: Pick<ChangesService, "get" | "phaseGate">;
  readonly requests: Pick<RequestsService, "gateState">;
};

type StartedState = Extract<Change["state"], { stage: "started" }>;

/** The reads behind the current gate of a change. */
export type GateSources = {
  readonly changes: Pick<ChangesService, "phaseGate">;
  readonly requests: Pick<RequestsService, "gateState">;
};

/** The gate of a started change's current phase, and where its request stands. */
export type CurrentGate = Readonly<{ phaseGate: PhaseGate; request: GateState }>;

/**
 * Reads the gate of `phase`; `undefined` when the change closed in the meantime. Refused when the
 * gate cannot be read, as with a pinned pack that is not installed.
 */
export async function readCurrentGate(
  { changes, requests }: GateSources,
  id: ChangeId,
  phase: StartedState["phase"],
): Async<CurrentGate | undefined, ChangeErrorCode> {
  const found = await changes.phaseGate(id);
  if (!found.ok) return found.error.code === "change-closed" ? ok(undefined) : found;
  const request = await requests.gateState(id, phase.phaseId, phase.iteration);
  return ok({ phaseGate: found.value, request });
}

/** The state the tool rules decide on, from a started change and its current gate. */
export function startedToolState(
  { paused, phase }: StartedState,
  { phaseGate, request }: CurrentGate,
): ChangeToolState {
  return {
    stage: "started",
    paused,
    phase: {
      id: phase.phaseId,
      kind: phase.kind,
      iteration: phase.iteration,
      gate: phaseGate.gate,
    },
    gateApproved: request.state === "approved",
  };
}

async function startedState(
  sources: StateSources,
  id: ChangeId,
  state: StartedState,
): Promise<ChangeToolState> {
  const read = await readCurrentGate(sources, id, state.phase);
  if (!read.ok) throw new Error(`gate of change ${id} unreadable: ${read.error.code}`);
  return read.value === undefined ? { stage: "closed" } : startedToolState(state, read.value);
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
