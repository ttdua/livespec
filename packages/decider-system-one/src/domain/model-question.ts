import type { CapabilityTag, ModelTier, SessionDecisionRequest } from "@livespec/contracts";
import { fit } from "@livespec/decider";
import { modelId, strongestTags } from "./candidate-facts.ts";
import { SESSION_RUBRIC, type Instruction } from "./rubric.ts";

export type ModelOption = {
  readonly tier: ModelTier;
  readonly costPerMTokens: number | null;
  readonly fit: number;
  readonly strongest: readonly CapabilityTag[];
};

export type ModelQuestion = {
  readonly type: "choice";
  readonly instructions: Instruction & { readonly policy: string };
  readonly criteria: Readonly<Record<string, ModelOption>>;
};

/** The `model` question: the rubric instruction with the mode's policy, one option per candidate. */
export function modelQuestion(r: SessionDecisionRequest): ModelQuestion {
  return {
    type: "choice",
    instructions: {
      ...SESSION_RUBRIC.modelInstruction,
      policy: SESSION_RUBRIC.modePolicies[r.mode],
    },
    criteria: Object.fromEntries(
      r.candidates.map((c) => [
        modelId(c.model),
        {
          tier: c.tier,
          costPerMTokens: c.costPerMTokens ?? null,
          fit: fit(c.scores, r.needs),
          strongest: strongestTags(c.scores),
        },
      ]),
    ),
  };
}
