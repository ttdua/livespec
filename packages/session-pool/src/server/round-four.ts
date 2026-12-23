import { roundFourOffer, type RuleCandidate, type Work } from "@livespec/decider";

/**
 * The candidates a session may be launched on. An implementer at fix round 4 that knows its previous
 * tier gets the round-four offer, each model with the offered efforts it has, or its own when it has
 * none of them. Every other session gets `candidates` unchanged.
 */
export function roundFourCandidates(
  work: Work,
  candidates: readonly RuleCandidate[],
  frontierAllowed: boolean,
): readonly RuleCandidate[] {
  if (work.kind !== "implementer" || work.fixRound !== 4 || work.previousTier === undefined) {
    return candidates;
  }
  const offer = roundFourOffer(candidates, work.previousTier, frontierAllowed);
  return offer.candidates.map((c) => {
    const shared = offer.efforts.filter((effort) => c.efforts?.includes(effort) === true);
    return shared.length > 0 ? { ...c, efforts: shared } : c;
  });
}
