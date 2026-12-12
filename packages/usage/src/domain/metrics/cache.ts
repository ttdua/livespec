import type { UsageRecord } from "@livespec/contracts";
import { byInstantThenId, groupBy } from "./order.ts";

export type CacheMetrics = {
  byRole: readonly { role: UsageRecord["role"]; hitRate?: number }[];
  byModel: readonly { modelId: string; hitRate?: number; lossesAfterEffortChange: number }[];
};

/** A cache read below this share of the previous step's read counts as lost. */
const LOSS_THRESHOLD = 0.5;

/** `cacheRead / (input + cacheRead)`; absent when both are 0. */
function hitRate(records: readonly UsageRecord[]): number | undefined {
  const read = records.reduce((n, r) => n + r.tokens.cacheRead, 0);
  const total = read + records.reduce((n, r) => n + r.tokens.input, 0);
  return total === 0 ? undefined : read / total;
}

function lossesAfterEffortChange(records: readonly UsageRecord[]): Map<string, number> {
  const losses = new Map<string, number>();
  const sessions = groupBy(
    records.filter((r) => r.sessionId !== undefined),
    (r) => r.sessionId,
  );
  for (const steps of sessions.values()) {
    const ordered = [...steps].toSorted(byInstantThenId);
    for (const [i, step] of ordered.entries()) {
      const prev = ordered[i - 1];
      if (
        prev !== undefined &&
        step.effort !== prev.effort &&
        prev.tokens.cacheRead > 0 &&
        step.tokens.cacheRead < prev.tokens.cacheRead * LOSS_THRESHOLD
      ) {
        losses.set(step.modelId, (losses.get(step.modelId) ?? 0) + 1);
      }
    }
  }
  return losses;
}

export function cacheMetrics(records: readonly UsageRecord[]): CacheMetrics {
  const losses = lossesAfterEffortChange(records);
  const optional = (rate: number | undefined) => (rate === undefined ? {} : { hitRate: rate });
  return {
    byRole: [...groupBy(records, (r) => r.role)].map(([role, rs]) => ({
      role,
      ...optional(hitRate(rs)),
    })),
    byModel: [...groupBy(records, (r) => r.modelId)].map(([modelId, rs]) => ({
      modelId,
      ...optional(hitRate(rs)),
      lossesAfterEffortChange: losses.get(modelId) ?? 0,
    })),
  };
}
