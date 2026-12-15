import {
  type DomainError,
  type Effort,
  type ModelTier,
  ok,
  type ProjectMode,
  type Result,
  type SessionDecision,
  type TagNeed,
} from "@livespec/contracts";
import type { ModelChoice, ModelRule, RuleCandidate } from "./candidate.ts";
import { chooseModel, chooseRoundFour } from "./choose-model.ts";
import { type CutPointSource, cutPointsFor, tierOf } from "./cutpoints.ts";
import { decideEffort, type EffortRule } from "./effort.ts";
import { roundFourOffer } from "./fix-loop.ts";
import { knowledgeScore } from "./knowledge.ts";
import { workProfile } from "./profile.ts";
import type { Work } from "./work.ts";

export type SessionRulesInput = {
  readonly work: Work;
  readonly candidates: readonly RuleCandidate[];
  readonly mode: ProjectMode;
  readonly frontierAllowed: boolean;
  /** Oldest first. */
  readonly recentScores: readonly number[];
  readonly allowTierDown: boolean;
  readonly reviewerIndependence: boolean;
};

export type RulesSessionDecision = SessionDecision & {
  readonly rule: ModelRule;
  readonly requestedTier: ModelTier;
  readonly effortRule: EffortRule;
  readonly tier: ModelTier;
  readonly fit: number;
  readonly knowledgeScore: number;
  readonly cutPoints: CutPointSource;
  readonly clamped: boolean;
};

type NoCandidate = DomainError<"no-candidate">;

function chooseFor(
  input: SessionRulesInput,
  needs: readonly TagNeed[],
  tier: ModelTier,
): { choice: Result<ModelChoice, NoCandidate>; offered: readonly Effort[] | undefined } {
  const { work } = input;
  if (work.kind === "implementer" && work.fixRound === 4 && work.previousTier !== undefined) {
    const offer = roundFourOffer(input.candidates, work.previousTier, input.frontierAllowed);
    const choice = chooseRoundFour(offer, needs);
    if (!choice.ok) return { choice, offered: undefined };
    const own = choice.value.candidate.efforts;
    if (own === undefined || own.length === 0) return { choice, offered: offer.efforts };
    const shared = offer.efforts.filter((effort) => own.includes(effort));
    return { choice, offered: shared.length > 0 ? shared : own };
  }
  const avoid =
    input.reviewerIndependence && (work.kind === "reviewer" || work.kind === "verifier")
      ? work.implementerModel
      : undefined;
  const choice = chooseModel({
    candidates: input.candidates,
    needs,
    tier,
    allowTierDown: input.allowTierDown,
    ...(avoid === undefined ? {} : { avoid }),
  });
  return { choice, offered: choice.ok ? choice.value.candidate.efforts : undefined };
}

export function decideSessionByRules(
  input: SessionRulesInput,
): Result<RulesSessionDecision, NoCandidate> {
  const needs = workProfile(input.work);
  const score = knowledgeScore(input.work);
  const { cutPoints, source } = cutPointsFor(input.recentScores, input.mode, input.frontierAllowed);
  const requestedTier = tierOf(score, cutPoints);
  const { choice, offered } = chooseFor(input, needs, requestedTier);
  if (!choice.ok) return choice;

  const { candidate, fit, rule } = choice.value;
  const effort = decideEffort({
    work: input.work,
    modelRule: rule,
    offered,
  });
  return ok({
    model: candidate.model,
    effort: effort.effort,
    reason: `rules: ${rule} → ${candidate.tier}, fit ${fit}`,
    rule,
    requestedTier,
    effortRule: effort.rule,
    tier: candidate.tier,
    fit,
    knowledgeScore: score,
    cutPoints: source,
    clamped: effort.clamped,
  });
}
