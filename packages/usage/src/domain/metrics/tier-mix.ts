import { MODEL_TIERS, type ModelTier, type UsageRecord } from "@livespec/contracts";
import { byInstantThenId, groupBy } from "./order.ts";

export type TierShares = Readonly<Partial<Record<ModelTier | "none", number>>>;

/** Share of distinct sessions per tier in percent, unrounded; `none` appears only when a session has no tier. */
export function tierMix(
  records: readonly UsageRecord[],
  targetMix?: TierShares,
): { actual: TierShares; target?: TierShares } {
  const withSession = records.filter((r) => r.role !== "decider" && r.sessionId !== undefined);
  const sessions = [...groupBy(withSession, (r) => r.sessionId).values()];
  const tiers = sessions.map(
    (rs) => [...rs].toSorted(byInstantThenId).find((r) => r.tier !== undefined)?.tier ?? "none",
  );
  const share = (tier: ModelTier | "none") =>
    (tiers.filter((t) => t === tier).length / tiers.length) * 100;
  const actual: Partial<Record<ModelTier | "none", number>> = {};
  if (tiers.length > 0) {
    for (const tier of MODEL_TIERS) actual[tier] = share(tier);
    if (tiers.includes("none")) actual.none = share("none");
  }
  return { actual, ...(targetMix === undefined ? {} : { target: targetMix }) };
}
