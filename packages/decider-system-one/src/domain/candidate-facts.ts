import {
  CAPABILITY_TAGS,
  type CapabilityTag,
  type ModelCandidate,
  type ModelRef,
  type TagNeed,
} from "@livespec/contracts";
import { fit } from "@livespec/decider";
import { offerableEfforts } from "./offered.ts";

const STRONGEST_COUNT = 3;

export const modelId = (m: ModelRef): string => `${m.agentId}/${m.modelId}`;

/** The capability tags a model scores highest on (operating traits excluded), best first. */
export function strongestTags(scores: ModelCandidate["scores"]): readonly CapabilityTag[] {
  return CAPABILITY_TAGS.map((tag, order) => ({ tag, order, score: scores[tag] ?? 0 }))
    .filter((entry) => entry.score > 0)
    .toSorted((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, STRONGEST_COUNT)
    .map((entry) => entry.tag);
}

/** What the decider is told about one candidate; unknown facts are `null`, never guessed. */
export function candidateState(c: ModelCandidate, needs: readonly TagNeed[]) {
  return {
    id: modelId(c.model),
    tier: c.tier,
    scores: c.scores,
    ...(c.costPerMTokens === undefined ? {} : { costPerMTokens: c.costPerMTokens }),
    scoresSource: c.scoresSource ?? null,
    fit: fit(c.scores, needs),
    efforts: c.efforts === undefined ? null : offerableEfforts(c.efforts),
  };
}
