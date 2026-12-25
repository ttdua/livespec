import { type EmptyTier, MODEL_TIERS, type ModelTier } from "@livespec/contracts";

const rankOf = (tier: ModelTier): number => MODEL_TIERS.indexOf(tier);

/**
 * The tier to use for `requested` among the tiers in `present`, which holds the tiers of every
 * model that may be used, free or busy: `requested` when present, else the nearest one in the
 * direction of `emptyTier`, else the nearest one in the other direction. A move never goes to
 * `frontier`. `undefined` when there is none.
 */
export function reachableTier(
  requested: ModelTier,
  present: ReadonlySet<ModelTier>,
  emptyTier: EmptyTier,
): ModelTier | undefined {
  if (present.has(requested)) return requested;
  const rank = rankOf(requested);
  const targets = MODEL_TIERS.filter((tier) => tier !== "frontier" && present.has(tier));
  const higher = targets.filter((tier) => rankOf(tier) > rank);
  const lower = targets.filter((tier) => rankOf(tier) < rank).toReversed();
  return emptyTier === "up" ? (higher[0] ?? lower[0]) : (lower[0] ?? higher[0]);
}

/** The rule of a move from `requested` to `used`; `undefined` when they are equal. */
export function moveRule(
  requested: ModelTier,
  used: ModelTier,
): "tier-up" | "tier-down" | undefined {
  if (requested === used) return undefined;
  return rankOf(used) > rankOf(requested) ? "tier-up" : "tier-down";
}
