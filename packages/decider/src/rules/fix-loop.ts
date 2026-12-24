import { type Effort, MODEL_TIERS, type ModelTier } from "@livespec/contracts";
import type { RuleCandidate } from "./candidate.ts";

export type FixLoopStep =
  | { readonly kind: "new-implementer" }
  | { readonly kind: "resume-implementer" }
  | { readonly kind: "fresh-implementer" }
  | { readonly kind: "resume-round-four"; readonly effort: "max" };

export type RoundFourOffer = {
  readonly candidates: readonly RuleCandidate[];
  readonly efforts: readonly Effort[];
};

/** Step of a unit's fix round, where round 1 is the first build. Throws RangeError below 1 or non-integer. */
export function fixLoopStep(fixRound: number): FixLoopStep {
  if (!Number.isInteger(fixRound) || fixRound < 1) {
    throw new RangeError(`fix round must be an integer >= 1, got ${fixRound}`);
  }
  if (fixRound === 1) return { kind: "new-implementer" };
  if (fixRound <= 3) return { kind: "resume-implementer" };
  if (fixRound === 4) return { kind: "fresh-implementer" };
  return { kind: "resume-round-four", effort: "max" };
}

/**
 * `roundFourOffer` with each candidate listing only the offer's efforts it has, or left as it is
 * when it has none of them.
 */
export function roundFourShortlist(
  candidates: readonly RuleCandidate[],
  implementerTier: ModelTier,
  frontierAllowed: boolean,
): RoundFourOffer {
  const offer = roundFourOffer(candidates, implementerTier, frontierAllowed);
  const narrowed = offer.candidates.map((c) => {
    const shared = offer.efforts.filter((effort) => c.efforts?.includes(effort) === true);
    return shared.length > 0 ? { ...c, efforts: shared } : c;
  });
  return { candidates: narrowed, efforts: offer.efforts };
}

/** Offer for round four; the candidates are filtered by tier rank and the frontier switch. */
export function roundFourOffer(
  candidates: readonly RuleCandidate[],
  implementerTier: ModelTier,
  frontierAllowed: boolean,
): RoundFourOffer {
  const rank = (tier: ModelTier): number => MODEL_TIERS.indexOf(tier);
  const allowed = frontierAllowed
    ? candidates
    : candidates.filter((candidate) => candidate.tier !== "frontier");

  const higher = allowed.filter((candidate) => rank(candidate.tier) > rank(implementerTier));
  if (higher.length > 0) {
    return { candidates: higher, efforts: ["low", "medium", "high", "xhigh"] };
  }

  const top = Math.max(-1, ...allowed.map((candidate) => rank(candidate.tier)));
  return {
    candidates: allowed.filter((candidate) => rank(candidate.tier) === top),
    efforts: ["xhigh"],
  };
}
