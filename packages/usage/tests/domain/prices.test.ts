import { describe, expect, test } from "bun:test";
import { StaticPriceCatalog } from "../testing.ts";
import { resolvePrice, type ModelRates, type PriceBook } from "../../src/domain/prices.ts";

const rates = (n: number): ModelRates => ({ input: n, output: n, cacheRead: n, cacheWrite: n });
const ZERO = rates(0);
const book = (
  overrides: [string, ModelRates][] = [],
  aliases: [string, string][] = [],
): PriceBook => ({ overrides: new Map(overrides), aliases: new Map(aliases) });

const catalog = new StaticPriceCatalog([
  { provider: "anthropic", modelId: "opus", rates: rates(4) },
  { provider: "free", modelId: "zero", rates: ZERO },
  { provider: "p1", modelId: "amb", rates: rates(1) },
  { provider: "p2", modelId: "amb", rates: rates(2) },
  { provider: "p1", modelId: "same", rates: rates(3) },
  { provider: "p2", modelId: "same", rates: rates(3) },
  { provider: "a", modelId: "x", rates: ZERO },
  { provider: "b", modelId: "y", rates: rates(7) },
]);

describe("resolvePrice", () => {
  test("registry price", () => {
    expect(resolvePrice("anthropic/opus", book(), catalog)).toEqual({
      kind: "priced",
      rates: rates(4),
      source: "registry",
    });
  });
  test("all-zero registry rates are unpriced", () => {
    expect(resolvePrice("free/zero", book(), catalog)).toEqual({ kind: "unpriced" });
  });
  test("unknown model is unpriced", () => {
    expect(resolvePrice("nobody/none", book(), catalog)).toEqual({ kind: "unpriced" });
  });
  test("override wins over the registry", () => {
    expect(resolvePrice("anthropic/opus", book([["anthropic/opus", rates(1)]]), catalog)).toEqual({
      kind: "priced",
      rates: rates(1),
      source: "override",
    });
  });
  test("all-zero override is priced zero", () => {
    expect(resolvePrice("anthropic/opus", book([["anthropic/opus", ZERO]]), catalog)).toEqual({
      kind: "priced",
      rates: ZERO,
      source: "override",
    });
  });
  test("alias maps onto a priced model", () => {
    expect(
      resolvePrice("proxy/opus", book([], [["proxy/opus", "anthropic/opus"]]), catalog),
    ).toEqual({ kind: "priced", rates: rates(4), source: "registry" });
  });
  test("aliases are followed once", () => {
    const b = book(
      [["b/y", rates(9)]],
      [
        ["a/x", "b/y"],
        ["b/y", "a/x"],
      ],
    );
    expect(resolvePrice("a/x", b, catalog)).toEqual({
      kind: "priced",
      rates: rates(9),
      source: "override",
    });
    expect(resolvePrice("b/y", b, catalog)).toEqual({ kind: "unpriced" });
  });
  test("alias onto a zero-rate registry model is unpriced", () => {
    expect(resolvePrice("proxy/z", book([], [["proxy/z", "free/zero"]]), catalog)).toEqual({
      kind: "unpriced",
    });
  });
  test("ambiguous bare id is unpriced", () => {
    expect(resolvePrice("amb", book(), catalog)).toEqual({ kind: "unpriced" });
  });
  test("unambiguous bare id is priced", () => {
    expect(resolvePrice("same", book(), catalog)).toEqual({
      kind: "priced",
      rates: rates(3),
      source: "registry",
    });
    expect(resolvePrice("opus", book(), catalog).kind).toBe("priced");
  });
});
