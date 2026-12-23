import { describe, expect, test } from "bun:test";
import { idOf, type UsageRecord } from "@livespec/contracts";
import { aggregate, USAGE_GROUPINGS, type UsageGrouping } from "../../src/domain/aggregate.ts";
import { costOf, sumCosts, type CostSummary, type RecordCost } from "../../src/domain/cost.ts";
import { groupKey } from "../../src/domain/group-key.ts";
import type { ResolvedPrice } from "../../src/domain/prices.ts";
import { usageRecord } from "../testing.ts";

const TZ = "Asia/Ho_Chi_Minh";

/** Deterministic LCG (Numerical Recipes constants); no Math.random in the domain tests. */
function lcg(seed: number) {
  let state = seed >>> 0;
  return (bound: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state % bound;
  };
}

const MODELS = ["anthropic/a", "anthropic/b", "openai/c", "google/d", "unknown/e"];
const PRICES: Record<string, ResolvedPrice> = {
  "anthropic/a": {
    kind: "priced",
    source: "registry",
    rates: { input: 0.011, output: 0.2, cacheRead: 0.011, cacheWrite: 0.2 },
  },
  "anthropic/b": {
    kind: "priced",
    source: "registry",
    rates: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  },
  "openai/c": {
    kind: "priced",
    source: "override",
    rates: { input: 0.2, output: 0.0005, cacheRead: 0.01, cacheWrite: 0 },
  },
  "google/d": {
    kind: "priced",
    source: "registry",
    rates: { input: 1.25, output: 10, cacheRead: 0.31, cacheWrite: 0 },
  },
  "unknown/e": { kind: "unpriced" },
};

const TIERS = [undefined, "basic", "broad", "deep", "frontier"] as const;
const PHASES = ["specify", "plan", "build", "review", "ship"] as const;
const ROLES = ["implementer", "reviewer", "decider"] as const;
const PROJECTS = ["p1", "p2", "p3"];

function generate(count: number): readonly UsageRecord[] {
  const next = lcg(42);
  const pick = <T>(xs: readonly T[]): T => {
    const i = next(xs.length);
    for (const [j, x] of xs.entries()) if (j === i) return x;
    throw new Error("pick from an empty list");
  };
  const tokenCount = () => next(5_000_000);
  return Array.from({ length: count }, (_, i) => {
    const tier = pick(TIERS);
    const phase = pick(PHASES);
    return usageRecord({
      id: idOf("usage-record", `r-${i}`),
      at: new Date(Date.UTC(2026, 0, 1) + next(60 * 86_400_000)),
      projectId: idOf("project", pick(PROJECTS)),
      ...(next(4) === 0 ? {} : { changeId: idOf("change", `c-${next(6)}`) }),
      ...(next(5) === 0 ? {} : { phaseKind: phase }),
      role: pick(ROLES),
      modelId: pick(MODELS),
      ...(tier === undefined ? {} : { tier }),
      tokens: {
        input: tokenCount(),
        output: tokenCount(),
        cacheRead: tokenCount(),
        cacheWrite: tokenCount(),
      },
      durationMs: next(10_000),
    });
  });
}

const costOfRecord = (r: UsageRecord): RecordCost =>
  costOf(r.tokens, PRICES[r.modelId] ?? { kind: "unpriced" });

/** Turns a row summary back into record-level costs: one priced entry, then one unpriced entry per unpriced record. */
function expand(summary: CostSummary): RecordCost[] {
  const unpriced = summary.status === "priced" ? 0 : summary.unpricedRecords;
  const priced: RecordCost[] =
    summary.status === "unpriced"
      ? []
      : [{ kind: "priced", nanoUsd: summary.nanoUsd, source: "registry" }];
  return [...priced, ...Array.from({ length: unpriced }, (): RecordCost => ({ kind: "unpriced" }))];
}

describe("Totals equal the sum of their rows", () => {
  const records = generate(1000);
  const expectedAll = sumCosts(records.map(costOfRecord));

  for (const grouping of USAGE_GROUPINGS) {
    test(`grouping by ${grouping}`, () => {
      const result = aggregate(records, costOfRecord, grouping, TZ);

      // Row costs re-expanded to record-level costs must sum to the total exactly.
      const expanded = result.rows.flatMap((r) => expand(r.cost));
      expect(result.total.cost).toEqual(sumCosts(expanded));
      expect(result.total.cost).toEqual(expectedAll);

      // Each row's cost equals sumCosts over its own records, grouped by the same key.
      const byKey = new Map<string | null, RecordCost[]>();
      for (const r of records) {
        const key = groupKey(r, grouping, TZ);
        const list = byKey.get(key) ?? [];
        list.push(costOfRecord(r));
        byKey.set(key, list);
      }
      for (const row of result.rows) {
        expect(row.cost).toEqual(sumCosts(byKey.get(row.key) ?? []));
      }
      expect(byKey.size).toBe(result.rows.length);

      for (const kind of ["input", "output", "cacheRead", "cacheWrite"] as const) {
        const rowSum = result.rows.reduce((n, r) => n + r.tokens[kind], 0);
        expect(result.total.tokens[kind]).toBe(rowSum);
      }
      expect(result.total.records).toBe(result.rows.reduce((n, r) => n + r.records, 0));
      expect(result.total.records).toBe(records.length);
    });
  }
});

describe("the generated data covers every cost status", () => {
  const records = generate(1000);
  const statuses = (grouping: UsageGrouping) =>
    new Set(aggregate(records, costOfRecord, grouping, TZ).rows.map((r) => r.cost.status));

  test("day grouping has a partial row (priced and unpriced records share a day)", () => {
    expect(statuses("day").has("partial")).toBe(true);
  });

  test("model grouping has priced and unpriced rows", () => {
    const model = statuses("model");
    expect(model.has("priced")).toBe(true);
    expect(model.has("unpriced")).toBe(true);
  });
});

describe("Rows equal the sum of their sub-rows", () => {
  const records = generate(1000);
  const result = aggregate(records, costOfRecord, "day", TZ, "provider");

  test("every row's stack adds up to the row", () => {
    for (const row of result.rows) {
      const stack = row.stack ?? [];
      const subCost = sumCosts(stack.flatMap((s) => expand(s.cost)));
      expect(subCost).toEqual(row.cost);
      for (const kind of ["input", "output", "cacheRead", "cacheWrite"] as const) {
        expect(stack.reduce((n, s) => n + s.tokens[kind], 0)).toBe(row.tokens[kind]);
      }
      expect(stack.reduce((n, s) => n + s.records, 0)).toBe(row.records);
    }
  });

  test("the total equals the sum of the rows", () => {
    expect(result.total.records).toBe(result.rows.reduce((n, r) => n + r.records, 0));
  });
});
