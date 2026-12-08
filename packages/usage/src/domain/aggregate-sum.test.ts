import { describe, expect, test } from "bun:test";
import { idOf, type UsageRecord } from "@livespec/contracts";
import { aggregate, USAGE_GROUPINGS } from "./aggregate.ts";
import { costOf, sumCosts, type RecordCost } from "./cost.ts";
import type { ResolvedPrice } from "./prices.ts";
import { usageRecord } from "../testing.ts";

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
  const pick = <T>(xs: readonly T[]): T => xs[next(xs.length)] as T;
  const tokenCount = () => next(5_000_000);
  return Array.from({ length: count }, (_, i) => {
    const tier = pick(TIERS);
    const phase = pick(PHASES);
    return usageRecord({
      id: idOf("usage-record", `r-${i}`),
      at: new Date(Date.UTC(2026, 0, 1) + next(60 * 86_400_000)),
      projectId: idOf("project", pick(PROJECTS)),
      changeId: next(4) === 0 ? undefined : idOf("change", `c-${next(6)}`),
      phaseKind: next(5) === 0 ? undefined : phase,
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

describe("Totals equal the sum of their rows", () => {
  const records = generate(1000);
  const expectedAll = sumCosts(records.map(costOfRecord));

  for (const grouping of USAGE_GROUPINGS) {
    test(`grouping by ${grouping}`, () => {
      const result = aggregate(records, costOfRecord, grouping, "Asia/Ho_Chi_Minh");

      // Row costs re-expanded: a priced row is its nano-USD, an unpriced count is its records.
      const rowCosts = result.rows.map((r) => r.cost);
      const rowNano = rowCosts.reduce((n, c) => n + ("nanoUsd" in c ? c.nanoUsd : 0), 0);
      const rowUnpriced = rowCosts.reduce(
        (n, c) => n + ("unpricedRecords" in c ? c.unpricedRecords : 0),
        0,
      );

      expect("nanoUsd" in result.total.cost ? result.total.cost.nanoUsd : 0).toBe(rowNano);
      expect(result.total.cost).toEqual(expectedAll);
      const totalUnpriced =
        "unpricedRecords" in result.total.cost ? result.total.cost.unpricedRecords : 0;
      expect(rowUnpriced).toBe(totalUnpriced);

      for (const kind of ["input", "output", "cacheRead", "cacheWrite"] as const) {
        const rowSum = result.rows.reduce((n, r) => n + r.tokens[kind], 0);
        expect(result.total.tokens[kind]).toBe(rowSum);
      }
      expect(result.total.records).toBe(result.rows.reduce((n, r) => n + r.records, 0));
      expect(result.total.records).toBe(records.length);
    });
  }
});
