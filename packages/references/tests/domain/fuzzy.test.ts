import { describe, expect, test } from "bun:test";
import { fuzzyTitleMatch } from "../../src/domain/fuzzy.ts";

describe("fuzzyTitleMatch", () => {
  test.each([
    [["per", "ip", "cpa"], "Per-IP cap", true],
    [["cahce"], "Cache warmup", true],
    [["retry", "header"], "Retry headr", true],
    [["cache", "zzz"], "Cache warmup", false],
    [["re"], "Retry-After header", true],
    [["ab"], "ac", false],
    [["équipe"], "Équipe Retry", true],
    [[], "Per-IP cap", false],
  ] as const)("%j vs %s", (words, title, expected) => {
    expect(fuzzyTitleMatch(words, title)).toBe(expected);
  });
});
