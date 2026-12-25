import type { Effort, ModelCandidate } from "@livespec/contracts";

/** A model candidate with the efforts it is offered. */
export type RuleCandidate = ModelCandidate & { readonly efforts?: readonly Effort[] };

/** Which rule chose the model. */
export type ModelRule =
  "cut" | "frontier" | "tier-up" | "tier-down" | "below-threshold" | "fix-round-four";

export type ModelChoice = {
  readonly candidate: RuleCandidate;
  readonly fit: number;
  readonly rule: ModelRule;
};
