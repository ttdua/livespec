import type { Effort } from "@livespec/contracts";
import type { EffortParameters } from "./effort-params.ts";
import { EFFORT_RANK, isRanked, type RankedEffort } from "./effort-score.ts";

export type EffortLevelInput = {
  readonly score: number | undefined;
  readonly answered: Effort;
  readonly params: EffortParameters;
  readonly offered: readonly Effort[];
  /** Absent: a first decision, no lowering check. */
  readonly current?: Effort;
};

/** The level a score falls in under the cuts, with no lowering margin. */
export function effortBand(score: number, p: EffortParameters): RankedEffort {
  if (score <= p.lowMax) return "low";
  if (score <= p.mediumMax) return "medium";
  if (score <= p.highMax) return "high";
  return "xhigh";
}

function upperCut(level: RankedEffort, p: EffortParameters): number {
  if (level === "low") return p.lowMax;
  if (level === "medium") return p.mediumMax;
  return p.highMax;
}

/** Nearest offered level by rank; the lower one on a tie. */
function nearestOffered(target: RankedEffort, offered: readonly Effort[]): Effort {
  const ranked = offered.filter(isRanked);
  if (ranked.length === 0 || ranked.includes(target)) return target;
  const distance = (e: RankedEffort): number => Math.abs(EFFORT_RANK[e] - EFFORT_RANK[target]);
  return ranked.reduce((best, e) => {
    const d = distance(e) - distance(best);
    return d < 0 || (d === 0 && EFFORT_RANK[e] < EFFORT_RANK[best]) ? e : best;
  });
}

/** Level for the score and cut points, lowering the current level only past the margin. */
export function effortLevel(input: EffortLevelInput): { level: Effort; score?: number } {
  const { score, answered, params, offered, current } = input;
  if (score === undefined) return { level: answered };
  const mapped = nearestOffered(effortBand(score, params), offered);
  if (current === undefined) return { level: mapped, score };
  const comparable: RankedEffort =
    isRanked(current) && offered.includes(current) ? current : "xhigh";
  if (!isRanked(mapped) || EFFORT_RANK[mapped] >= EFFORT_RANK[comparable])
    return { level: mapped, score };
  const lowerOk = score <= upperCut(mapped, params) - params.lowerMargin;
  return { level: lowerOk ? mapped : current, score };
}
