import type { Effort } from "@livespec/contracts";

export const EFFORT_RANK = { low: 0, medium: 1, high: 2, xhigh: 3 } as const;
export type RankedEffort = keyof typeof EFFORT_RANK;

export function isRanked(effort: Effort): effort is RankedEffort {
  return Object.hasOwn(EFFORT_RANK, effort);
}

/** Expected rank of the answer, renormalised over the offered levels, rounded to 3 decimals. */
export function effortScore(
  probabilities: Readonly<Partial<Record<Effort, number>>> | undefined,
  offered: readonly Effort[],
): number | undefined {
  if (probabilities === undefined) return undefined;
  const levels = offered.filter(isRanked);
  const weight = (level: RankedEffort): number => probabilities[level] ?? 0;
  const sum = levels.reduce((total, level) => total + weight(level), 0);
  if (!(sum > 0)) return undefined;
  const expected = levels.reduce(
    (total, level) => total + EFFORT_RANK[level] * (weight(level) / sum),
    0,
  );
  return Math.round(expected * 1000) / 1000;
}
