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
  const withChange = records.filter((r) => r.changeId !== undefined);
  return [...groupBy(withChange, (r) => r.changeId as ChangeId)].map(([changeId, rs]) => ({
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

/** Mean cost of the changes behind `mergedChangeRecords` (all retained records of merged changes), half up. */
export function costPerMergedChange(
  mergedChangeRecords: readonly UsageRecord[],
  costOf: CostOf,
): CostSummary | "none" {
  const changes = new Set<ChangeId>();
  for (const r of mergedChangeRecords) if (r.changeId !== undefined) changes.add(r.changeId);
  if (changes.size === 0) return "none";
  const total = summarize(mergedChangeRecords, costOf);
  if (total.status === "unpriced") return total;
  const n = changes.size;
  return { ...total, nanoUsd: Math.floor((2 * total.nanoUsd + n) / (2 * n)) };
}
