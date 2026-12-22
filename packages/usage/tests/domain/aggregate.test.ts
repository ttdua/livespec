import { describe, expect, test } from "bun:test";
import { idOf, type UsageRecord } from "@livespec/contracts";
import { costOf, type RecordCost } from "../../src/domain/cost.ts";
import { aggregate } from "../../src/domain/aggregate.ts";
import type { ResolvedPrice } from "../../src/domain/prices.ts";
import { usageRecord } from "../testing.ts";

const rates = { input: 1, output: 0, cacheRead: 0, cacheWrite: 0 };
const registry = (r: typeof rates): ResolvedPrice => ({
  kind: "priced",
  rates: r,
  source: "registry",
});

/** Costs a record by its model id; ids missing from the table are unpriced. */
const costsBy =
  (table: Record<string, ResolvedPrice>) =>
  (r: UsageRecord): RecordCost =>
    costOf(r.tokens, table[r.modelId] ?? { kind: "unpriced" });

const priced = costsBy({ "anthropic/claude-x": registry(rates) });
const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

describe("aggregate", () => {
  test("all unpriced total has no cost value", () => {
    const records = [usageRecord({ modelId: "x/a" }), usageRecord({ modelId: "x/b" })];
    const result = aggregate(records, priced, "day", "UTC");
    expect(result.total.cost).toEqual({ status: "unpriced", unpricedRecords: 2 });
    expect("nanoUsd" in result.total.cost).toBe(false);
  });

  test("day follows the time zone", () => {
    const records = [usageRecord({ at: new Date("2026-01-01T23:30:00Z") })];
    const result = aggregate(records, priced, "day", "Asia/Ho_Chi_Minh");
    expect(result.rows.map((r) => r.key)).toEqual(["2026-01-02"]);
  });

  test("day defaults to UTC keys when grouped in UTC", () => {
    const records = [usageRecord({ at: new Date("2026-01-01T23:30:00Z") })];
    const result = aggregate(records, priced, "day", "UTC");
    expect(result.rows.map((r) => r.key)).toEqual(["2026-01-01"]);
  });

  test("tier grouping keeps untiered records in a null row and rows add up", () => {
    const records = [
      usageRecord({ tier: "deep", tokens: { ...tokens, input: 10 } }),
      usageRecord({ tier: "deep", tokens: { ...tokens, input: 20 } }),
      usageRecord({ tokens: { ...tokens, input: 5 } }),
    ];
    const result = aggregate(records, priced, "tier", "UTC");
    expect(result.rows.map((r) => [r.key, r.records])).toEqual([
      ["deep", 2],
      [null, 1],
    ]);
    const rowRecords = result.rows.reduce((n, r) => n + r.records, 0);
    expect(rowRecords).toBe(result.total.records);
    expect(result.rows.reduce((n, r) => n + r.tokens.input, 0)).toBe(35);
    expect(result.total.tokens.input).toBe(35);
  });

  test("provider is the model id prefix, else the agent id", () => {
    const records = [
      usageRecord({ modelId: "anthropic/claude-x" }),
      usageRecord({ modelId: "gpt-y", agentId: idOf("agent", "codex") }),
    ];
    const result = aggregate(records, priced, "provider", "UTC");
    expect(result.rows.map((r) => r.key)).toEqual(["anthropic", "codex"]);
  });

  test("cache hit rate is cache read over input plus cache read", () => {
    const records = [
      usageRecord({ tokens: { input: 300, output: 0, cacheRead: 700, cacheWrite: 0 } }),
    ];
    const result = aggregate(records, priced, "day", "UTC");
    expect(result.rows[0]?.cacheHitRate).toBe(0.7);
    expect(result.total.cacheHitRate).toBe(0.7);
  });

  test("cache hit rate is absent when input and cache read are zero", () => {
    const records = [usageRecord({ tokens: { input: 0, output: 9, cacheRead: 0, cacheWrite: 4 } })];
    const result = aggregate(records, priced, "day", "UTC");
    expect(result.rows[0]?.cacheHitRate).toBeUndefined();
    expect(result.total.cacheHitRate).toBeUndefined();
  });

  test("a day with a priced and an unpriced record is partial with the priced cost", () => {
    const records = [
      usageRecord({ modelId: "anthropic/claude-x", tokens: { ...tokens, input: 2_000_000 } }),
      usageRecord({ modelId: "unknown/z", tokens: { ...tokens, input: 7 } }),
    ];
    const result = aggregate(records, priced, "day", "UTC");
    expect(result.rows[0]?.cost).toEqual({
      status: "partial",
      nanoUsd: 2_000_000_000,
      unpricedRecords: 1,
    });
    expect(result.rows[0]?.tokens.input).toBe(2_000_007);
  });

  test("a model whose records are all unpriced is an unpriced row", () => {
    const records = [
      usageRecord({ modelId: "anthropic/claude-x", tokens: { ...tokens, input: 1_000_000 } }),
      usageRecord({ modelId: "unknown/z", tokens: { ...tokens, input: 3 } }),
      usageRecord({ modelId: "unknown/z", tokens: { ...tokens, input: 4 } }),
    ];
    const result = aggregate(records, priced, "model", "UTC");
    const unknown = result.rows.find((r) => r.key === "unknown/z");
    expect(unknown?.cost).toEqual({ status: "unpriced", unpricedRecords: 2 });
    expect(unknown?.tokens.input).toBe(7);
    expect(unknown?.records).toBe(2);
  });

  test("steps of one session keep their own phase and unit", () => {
    const session = idOf("session", "session-1");
    const records = [
      usageRecord({
        sessionId: session,
        phaseKind: "build",
        unitId: idOf("unit", "unit-a"),
      }),
      usageRecord({
        sessionId: session,
        phaseKind: "build",
        unitId: idOf("unit", "unit-a"),
      }),
      usageRecord({
        sessionId: session,
        phaseKind: "review",
        unitId: idOf("unit", "unit-b"),
      }),
    ];
    const result = aggregate(records, priced, "phase", "UTC");
    expect(result.rows.map((r) => [r.key, r.records])).toEqual([
      ["build", 2],
      ["review", 1],
    ]);
    // Units: records of unit-a are all build, unit-b's only step is review.
    const unitA = records.filter((r) => r.unitId === "unit-a");
    const unitB = records.filter((r) => r.unitId === "unit-b");
    expect(aggregate(unitA, priced, "phase", "UTC").rows.map((r) => [r.key, r.records])).toEqual([
      ["build", 2],
    ]);
    expect(aggregate(unitB, priced, "phase", "UTC").rows.map((r) => [r.key, r.records])).toEqual([
      ["review", 1],
    ]);
  });

  test("provider of model id `anthropic/` is `anthropic`, with an empty model", () => {
    // parseModelId splits at the first `/`: provider `anthropic`, model `` (empty).
    const records = [usageRecord({ modelId: "anthropic/", agentId: idOf("agent", "codex") })];
    const result = aggregate(records, priced, "provider", "UTC");
    expect(result.rows.map((r) => r.key)).toEqual(["anthropic"]);
  });
});

describe("aggregate by agent and stacked sub-rows", () => {
  test("group by agent", () => {
    const records = [
      usageRecord({ agentId: idOf("agent", "pi") }),
      usageRecord({ agentId: idOf("agent", "codex") }),
      usageRecord({}),
    ];
    const result = aggregate(records, priced, "agent", "UTC");
    expect(result.rows.map((r) => r.key)).toEqual(["codex", "pi", null]);
  });

  test("days stacked by provider", () => {
    const records = [
      usageRecord({
        at: new Date("2026-12-01T10:00:00Z"),
        modelId: "anthropic/x",
        tokens: { ...tokens, input: 1_000_000 },
      }),
      usageRecord({
        at: new Date("2026-12-01T11:00:00Z"),
        modelId: "openai/y",
        tokens: { ...tokens, input: 2_000_000 },
      }),
      usageRecord({ at: new Date("2026-12-02T10:00:00Z"), modelId: "local/z" }),
    ];
    const costs = costsBy({
      "anthropic/x": registry({ input: 1, output: 0, cacheRead: 0, cacheWrite: 0 }),
      "openai/y": registry({ input: 1, output: 0, cacheRead: 0, cacheWrite: 0 }),
    });
    const result = aggregate(records, costs, "day", "UTC", "provider");
    const [day1, day2] = result.rows;
    expect(day1?.cost).toEqual({ status: "priced", nanoUsd: 3_000_000_000 });
    expect(day1?.stack?.map((s) => [s.key, s.cost])).toEqual([
      ["anthropic", { status: "priced", nanoUsd: 1_000_000_000 }],
      ["openai", { status: "priced", nanoUsd: 2_000_000_000 }],
    ]);
    expect(day2?.cost).toEqual({ status: "unpriced", unpricedRecords: 1 });
    expect(day2?.stack?.map((s) => [s.key, s.cost])).toEqual([
      ["local", { status: "unpriced", unpricedRecords: 1 }],
    ]);
  });

  test("no stack without stackBy", () => {
    const records = [usageRecord({ modelId: "anthropic/x" })];
    const result = aggregate(records, priced, "day", "UTC");
    expect(result.rows.every((r) => r.stack === undefined)).toBe(true);
  });
});
