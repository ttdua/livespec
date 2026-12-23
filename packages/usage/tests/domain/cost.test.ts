import { describe, expect, test } from "bun:test";
import { costOf, sumCosts, type RecordCost } from "../../src/domain/cost.ts";
import type { ResolvedPrice } from "../../src/domain/prices.ts";

const priced = (
  rates: ResolvedPrice extends infer R ? (R extends { rates: infer X } ? X : never) : never,
): ResolvedPrice => ({
  kind: "priced",
  rates,
  source: "registry",
});
const tokens = (input: number, output = 0, cacheRead = 0, cacheWrite = 0) => ({
  input,
  output,
  cacheRead,
  cacheWrite,
});

describe("costOf", () => {
  test("opus scenario", () => {
    const p = priced({ input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 });
    expect(costOf(tokens(1e6, 1e6, 1e6, 1e6), p)).toEqual({
      kind: "priced",
      nanoUsd: 29_200_000_000,
      source: "registry",
    });
  });
  test("tier scenario", () => {
    const p = priced({
      input: 0.11,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      tiers: [{ inputTokensAbove: 100_000, input: 0.55, output: 0, cacheRead: 0, cacheWrite: 0 }],
    });
    expect(costOf(tokens(150_000), p)).toMatchObject({ nanoUsd: 82_500_000 });
  });
  test("tier is chosen on input plus cache tokens", () => {
    const p = priced({
      input: 1,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      tiers: [{ inputTokensAbove: 100_000, input: 2, output: 0, cacheRead: 0, cacheWrite: 0 }],
    });
    expect(costOf(tokens(60_000, 0, 50_000), p)).toMatchObject({ nanoUsd: 120_000_000 });
    expect(costOf(tokens(50_000, 0, 50_000), p)).toMatchObject({ nanoUsd: 50_000_000 });
  });
  test("highest qualifying tier wins", () => {
    const t = { output: 0, cacheRead: 0, cacheWrite: 0 };
    const p = priced({
      input: 1,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      tiers: [
        { inputTokensAbove: 200_000, input: 3, ...t },
        { inputTokensAbove: 100_000, input: 2, ...t },
      ],
    });
    expect(costOf(tokens(250_000), p)).toMatchObject({ nanoUsd: 750_000_000 });
  });
  test("rounds half up per token kind", () => {
    const p = priced({ input: 0.0005, output: 0, cacheRead: 0, cacheWrite: 0 });
    expect(costOf(tokens(1), p)).toMatchObject({ nanoUsd: 1 });
    expect(costOf(tokens(0), p)).toMatchObject({ nanoUsd: 0 });
  });
  test("unpriced stays unpriced", () => {
    expect(costOf(tokens(5), { kind: "unpriced" })).toEqual({ kind: "unpriced" });
  });
});

describe("sumCosts", () => {
  const p = (nanoUsd: number): RecordCost => ({ kind: "priced", nanoUsd, source: "registry" });
  const u: RecordCost = { kind: "unpriced" };
  test("empty is priced zero", () => {
    expect(sumCosts([])).toEqual({ status: "priced", nanoUsd: 0 });
  });
  test("all priced", () => {
    expect(sumCosts([p(1), p(2)])).toEqual({ status: "priced", nanoUsd: 3 });
  });
  test("mixed is partial", () => {
    expect(sumCosts([p(2), u])).toEqual({ status: "partial", nanoUsd: 2, unpricedRecords: 1 });
  });
  test("all unpriced has no nanoUsd", () => {
    const s = sumCosts([u, u]);
    expect(s).toEqual({ status: "unpriced", unpricedRecords: 2 });
    expect("nanoUsd" in s).toBe(false);
  });
});
