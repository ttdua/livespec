import type { CapabilityTag, ModelTier, SessionDecisionRequest } from "@livespec/contracts";
import { candidateState, strongestTags } from "./candidate-facts.ts";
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
      r.candidates.map((c) => {
        const facts = candidateState(c, r.needs);
        const option: ModelOption = {
          tier: facts.tier,
          costPerMTokens: facts.costPerMTokens ?? null,
          fit: facts.fit,
          strongest: strongestTags(c.scores),
        };
        return [facts.id, option];
      }),
    ),
  };
}
