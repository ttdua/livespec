import type { ChangeId, PhaseKind, UsageRecord } from "@livespec/contracts";
import { sumCosts, type CostSummary, type RecordCost } from "../cost.ts";
import { groupBy } from "./order.ts";

export type CostOf = (r: UsageRecord) => RecordCost;

const summarize = (records: readonly UsageRecord[], costOf: CostOf): CostSummary =>
  sumCosts(records.map(costOf));

export function costPerChange(
  records: readonly UsageRecord[],
  costOf: CostOf,
): { changeId: ChangeId; cost: CostSummary }[] {
  const withChange = records.filter(
    (r): r is UsageRecord & { changeId: ChangeId } => r.changeId !== undefined,
  );
  return [...groupBy(withChange, (r) => r.changeId)].map(([changeId, rs]) => ({
    changeId,
    cost: summarize(rs, costOf),
  }));
}

export function costPerPhase(
  records: readonly UsageRecord[],
  costOf: CostOf,
): { phaseKind: PhaseKind | null; cost: CostSummary }[] {
  return [...groupBy(records, (r) => r.phaseKind ?? null)].map(([phaseKind, rs]) => ({
    phaseKind,
    cost: summarize(rs, costOf),
  }));
}

/** Mean of a total over `n` items, nanodollars half up; an unpriced total stays as it is. */
export function meanCost(total: CostSummary, n: number): CostSummary {
  if (total.status === "unpriced") return total;
  return { ...total, nanoUsd: Math.floor((2 * total.nanoUsd + n) / (2 * n)) };
}

/** Mean cost over the merged changes (their retained records only), half up; `none` when no change merged. */
export function costPerMergedChange(
  mergedChangeRecords: readonly UsageRecord[],
  mergedChangeIds: ReadonlySet<ChangeId>,
  costOf: CostOf,
): CostSummary | "none" {
  const n = mergedChangeIds.size;
  if (n === 0) return "none";
  const total = summarize(
    mergedChangeRecords.filter((r) => r.changeId !== undefined && mergedChangeIds.has(r.changeId)),
    costOf,
  );
  return meanCost(total, n);
}
