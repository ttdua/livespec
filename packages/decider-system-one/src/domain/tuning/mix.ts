import { tierOf } from "@livespec/decider";
import { effortBand } from "../effort-level.ts";
import type { EffortParameters } from "../effort-params.ts";
import type { RankedEffort } from "../effort-score.ts";
import type { DecisionRecord } from "../records.ts";
import { isPolicyRecord, isTriggered } from "./triggered.ts";
import { tierCutPointsOf } from "../session-choice.ts";
import type { TierParameters } from "../tier-params.ts";
import type { EffortSample, TierSample } from "./samples.ts";
import { EPS, type EffortShares, type TierShares, type TuningPolicy } from "./types.ts";

type Kind = "effort" | "tier";
type Mix = Readonly<Record<string, number>>;

const LEVELS: Readonly<Record<Kind, readonly string[]>> = {
  effort: ["low", "medium", "high", "xhigh"],
  tier: ["basic", "broad", "deep", "frontier"],
};

const RANKS: Mix = {
  low: 0,
  medium: 1,
  high: 2,
  xhigh: 3,
  basic: 0,
  broad: 1,
  deep: 2,
  frontier: 3,
};

const percentOf = (count: number, total: number): number =>
  total === 0 ? 0 : (count * 100) / total;

/** The effort decisions the shares count: triggered ones the rules did not settle by policy. */
const isCounted = (r: DecisionRecord): boolean => isTriggered(r) && !isPolicyRecord(r);

/** Percent of the session and counted effort records an entry did not answer (rules fell back). */
export function rulesFallbackShare(records: readonly DecisionRecord[]): number {
  const decided = records.filter((r) => r.kind === "session" || isCounted(r));
  return percentOf(decided.filter((r) => r.entry === "rules").length, decided.length);
}

/** Percent of effort decisions that kept the current level. */
export function noopShare(records: readonly DecisionRecord[]): number {
  const efforts = records.filter((r) => isCounted(r) && r.effort !== undefined);
  return percentOf(efforts.filter((r) => r.effort?.noop === true).length, efforts.length);
}

/** Percent of samples per level, each score mapped through the cuts with no margin. */
export function effortMix(samples: readonly EffortSample[], p: EffortParameters): EffortShares {
  const counts: Record<RankedEffort, number> = { low: 0, medium: 0, high: 0, xhigh: 0 };
  for (const s of samples) counts[effortBand(s.score, p)] += 1;
  const share = (level: RankedEffort): number => percentOf(counts[level], samples.length);
  return { low: share("low"), medium: share("medium"), high: share("high"), xhigh: share("xhigh") };
}

/**
 * Tier mix of the window. `basic`, `broad` and `deep` are shares of all samples; `frontier` is
 * the share of the frontier-offered samples that map to frontier.
 */
export function tierMix(
  samples: readonly TierSample[],
  p: TierParameters,
): { readonly shares: TierShares; readonly frontierOffered: number } {
  const counts = { basic: 0, broad: 0, deep: 0, frontier: 0 };
  for (const s of samples) counts[tierOf(s.score, tierCutPointsOf(p, s.frontierOffered))] += 1;
  const frontierOffered = samples.filter((s) => s.frontierOffered).length;
  return {
    shares: {
      basic: percentOf(counts.basic, samples.length),
      broad: percentOf(counts.broad, samples.length),
      deep: percentOf(counts.deep, samples.length),
      frontier: percentOf(counts.frontier, frontierOffered),
    },
    frontierOffered,
  };
}

/** Largest gap out of band; 0 when every level is in band. The frontier gap is one-sided. */
export function distance(mix: Mix, target: Mix, policy: TuningPolicy, kind: Kind): number {
  const gaps = LEVELS[kind].map((level) => {
    const gap = (mix[level] ?? 0) - (target[level] ?? 0);
    if (kind === "tier" && level === "frontier") return gap > policy.frontierBand + EPS ? gap : 0;
    return Math.abs(gap) > policy.band + EPS ? Math.abs(gap) : 0;
  });
  return Math.max(0, ...gaps);
}

/** Mean level rank of a mix (low/basic 0 … xhigh/frontier 3). */
export function meanRank(mix: Mix): number {
  return (
    Object.entries(mix).reduce((sum, [level, share]) => sum + (RANKS[level] ?? 0) * share, 0) / 100
  );
}

/** Adjacent pairs whose boundary moves up: more share at or below the lower level. */
export function shiftedPairs(
  current: Mix,
  next: Mix,
  kind: Kind,
): readonly { readonly lower: string; readonly higher: string }[] {
  const levels = LEVELS[kind];
  let before = 0;
  let after = 0;
  const pairs: { lower: string; higher: string }[] = [];
  levels.slice(0, -1).forEach((lower, i) => {
    before += current[lower] ?? 0;
    after += next[lower] ?? 0;
    const higher = levels[i + 1];
    if (higher !== undefined && after - before > EPS) pairs.push({ lower, higher });
  });
  return pairs;
}
