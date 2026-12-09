import { NEED_WEIGHTS, type Scored, type TagNeed } from "@livespec/contracts";

export const FIT_THRESHOLD = 0.6;

/** Weighted share of the profile covered by a model's scores, rounded to 3 decimals. */
export function fit(
  scores: Readonly<Partial<Record<Scored, number>>>,
  needs: readonly TagNeed[],
): number {
  let covered = 0;
  let total = 0;
  for (const need of needs) {
    const weight = NEED_WEIGHTS[need.weight];
    covered += weight * (scores[need.tag] ?? 0);
    total += weight;
  }
  if (total === 0) return 0;
  return Math.round((covered / total) * 1000) / 1000;
}
