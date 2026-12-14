import { addUsage, ZERO_USAGE, type TokenUsage, type UsageRecord } from "@livespec/contracts";
import { sumCosts, type CostSummary, type RecordCost } from "./cost.ts";
import { groupKey, type UsageGrouping } from "./group-key.ts";

export { USAGE_GROUPINGS, type UsageGrouping } from "./group-key.ts";

export type UsageSubRow = Omit<UsageRow, "stack">;

export type UsageRow = {
  readonly key: string | null;
  readonly cost: CostSummary;
  readonly tokens: TokenUsage;
  readonly records: number;
  readonly cacheHitRate?: number;
  readonly stack?: readonly UsageSubRow[];
};

export type UsageAggregate = {
  readonly rows: readonly UsageRow[];
  readonly total: Omit<UsageRow, "key" | "stack">;
};

type Accumulator = {
  costs: RecordCost[];
  tokens: TokenUsage;
  records: number;
  /** Sub-accumulators by the `stackBy` key; empty unless stacking. */
  stack: Map<string | null, Accumulator>;
};

const emptyAccumulator = (): Accumulator => ({
  costs: [],
  tokens: ZERO_USAGE,
  records: 0,
  stack: new Map(),
});

function add(acc: Accumulator, record: UsageRecord, cost: RecordCost): void {
  acc.costs.push(cost);
  acc.tokens = addUsage(acc.tokens, record.tokens);
  acc.records += 1;
}

/** Cache read over input plus cache read; absent when both are zero. */
function cacheHitRate(tokens: TokenUsage): number | undefined {
  const denominator = tokens.input + tokens.cacheRead;
  return denominator === 0 ? undefined : tokens.cacheRead / denominator;
}

function finish(acc: Accumulator): Omit<UsageRow, "key" | "stack"> {
  const rate = cacheHitRate(acc.tokens);
  return {
    cost: sumCosts(acc.costs),
    tokens: acc.tokens,
    records: acc.records,
    ...(rate === undefined ? {} : { cacheHitRate: rate }),
  };
}

/** Ascending by key; the `null` row sorts last. */
function byKey(a: UsageRow, b: UsageRow): number {
  if (a.key === b.key) return 0;
  if (a.key === null) return 1;
  if (b.key === null) return -1;
  return a.key < b.key ? -1 : 1;
}

/** One pass: each record joins one row and the total; totals equal the sum of the rows. */
export function aggregate(
  records: readonly UsageRecord[],
  costOf: (r: UsageRecord) => RecordCost,
  groupBy: UsageGrouping,
  timeZone: string,
  stackBy?: UsageGrouping,
): UsageAggregate {
  const groups = new Map<string | null, Accumulator>();
  const total = emptyAccumulator();
  for (const record of records) {
    const key = groupKey(record, groupBy, timeZone);
    const cost = costOf(record);
    let acc = groups.get(key);
    if (acc === undefined) {
      acc = emptyAccumulator();
      groups.set(key, acc);
    }
    add(acc, record, cost);
    add(total, record, cost);
    if (stackBy !== undefined) {
      const subKey = groupKey(record, stackBy, timeZone);
      let sub = acc.stack.get(subKey);
      if (sub === undefined) {
        sub = emptyAccumulator();
        acc.stack.set(subKey, sub);
      }
      add(sub, record, cost);
    }
  }
  const rows: UsageRow[] = [...groups].map(([key, acc]) => ({
    key,
    ...finish(acc),
    ...(stackBy === undefined ? {} : { stack: stackOf(acc) }),
  }));
  return { rows: rows.toSorted(byKey), total: finish(total) };
}

function stackOf(acc: Accumulator): UsageSubRow[] {
  return [...acc.stack].map(([key, sub]): UsageSubRow => ({ key, ...finish(sub) })).toSorted(byKey);
}
