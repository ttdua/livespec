import { expect, test } from "bun:test";
import { parseQuery } from "../../src/domain/query.ts";
import { bestTier, classifyTitle, clampLimit, compareResults } from "../../src/server/ranking.ts";

test("classifyTitle tiers", () => {
  expect(classifyTitle(parseQuery("cache"), "Cache warmup", "")).toBe(1);
  expect(classifyTitle(parseQuery("cahce"), "Cache warmup", "")).toBe(2);
  expect(classifyTitle(parseQuery("re"), "Per-IP cap", "docs/retry")).toBe(2);
  expect(classifyTitle(parseQuery("zebra"), "Per-IP cap", "")).toBeUndefined();
  expect(classifyTitle(parseQuery("ap"), "Per-IP cap", "")).toBeUndefined();
  expect(classifyTitle(parseQuery(""), "Per-IP cap", "")).toBe(1);
  expect(classifyTitle(parseQuery("!!!"), "Per-IP cap", "")).toBeUndefined();
  expect(classifyTitle(parseQuery("zq"), "Per-IP cap", "")).toBeUndefined();
});

test("bestTier keeps the lowest tier", () => {
  expect(bestTier(1, true)).toBe(1);
  expect(bestTier(2, true)).toBe(2);
  expect(bestTier(undefined, true)).toBe(3);
  expect(bestTier(undefined, false)).toBeUndefined();
});

test("compareResults orders tier, open, recency, title", () => {
  const base = { tier: 1, open: true, updatedAt: 5, title: "b" } as const;
  const rows = [
    { ...base, title: "z", tier: 2 },
    { ...base, open: false },
    { ...base, updatedAt: 1 },
    { ...base, title: "a" },
    base,
  ] as const;
  const sorted = rows
    .toSorted(compareResults)
    .map((r) => `${r.tier}${r.open}${r.updatedAt}${r.title}`);
  expect(sorted).toEqual(["1true5a", "1true5b", "1true1b", "1false5b", "2true5z"]);
});

test("clampLimit", () => {
  expect(clampLimit()).toBe(20);
  expect(clampLimit(0)).toBe(1);
  expect(clampLimit(99)).toBe(50);
  expect(clampLimit(7)).toBe(7);
});
