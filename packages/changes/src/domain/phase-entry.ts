import type { ChangeState, FlowPhase } from "./change.ts";

type StartedState = Extract<ChangeState, { stage: "started" }>;

/** The started state positioned at `phase`, at 1 + the highest iteration it ever had. */
export function enterPhase(state: StartedState, phase: FlowPhase): StartedState {
  const iteration = (state.phaseIterations[phase.id] ?? 0) + 1;
  return {
    ...state,
    phase: { phaseId: phase.id, kind: phase.kind, iteration },
    phaseIterations: { ...state.phaseIterations, [phase.id]: iteration },
  };
}
