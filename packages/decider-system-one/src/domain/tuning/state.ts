import type { ProjectMode, TuningParameter } from "@livespec/contracts";
import type { StepInput, TuningState } from "./types.ts";

/** The stored state of a parameter and mode, or an empty one. */
export const stateOf = (
  input: StepInput,
  parameter: TuningParameter,
  mode: ProjectMode,
): TuningState =>
  input.states.find((s) => s.parameter === parameter && s.mode === mode) ?? { parameter, mode };
