import type { ModelTier } from "@livespec/contracts";

const TIER_RANK = { basic: 0, broad: 1, deep: 2, frontier: 3 } as const satisfies Record<
  ModelTier,
  number
>;

/** Expected rank of the answer, renormalised over the offered tiers, rounded to 3 decimals. */
export function tierScore(
  probabilities: Readonly<Partial<Record<ModelTier, number>>> | undefined,
  offered: readonly ModelTier[],
): number | undefined {
  if (probabilities === undefined) return undefined;
  const weight = (tier: ModelTier): number => probabilities[tier] ?? 0;
  const sum = offered.reduce((total, tier) => total + weight(tier), 0);
  if (!(sum > 0)) return undefined;
  const expected = offered.reduce(
    (total, tier) => total + TIER_RANK[tier] * (weight(tier) / sum),
    0,
  );
  return Math.round(expected * 1000) / 1000;
}
