import { describe, expect, test } from "bun:test";
import {
  compactionFor,
  densityOf,
  estimateTokens,
  shareOf,
  SHARES,
  shorten,
  shortenEvenly,
} from "../../src/domain/context-budget.ts";

const SMALL = { contextWindow: 32000, maxTokens: 4000 };
const MARKER = /\n\[… (\d+) characters left out …\]\n/;

test("Thresholds follow the model", () => {
  expect(compactionFor(SMALL, 1)).toEqual({
    reserveTokens: 5600,
    keepRecentTokens: 8000,
    backgroundTokens: 10400,
  });
  expect(compactionFor({ contextWindow: 1_000_000, maxTokens: 64000 }, 1)).toEqual({
    reserveTokens: 114000,
    keepRecentTokens: 250000,
    backgroundTokens: 386000,
  });
});

test("Maximum output as large as the window", () => {
  const set = compactionFor({ contextWindow: 131072, maxTokens: 131072 }, 1);
  expect(set.reserveTokens).toBe(52428);
  expect(Math.abs(set.keepRecentTokens - 131072 * 0.15)).toBeLessThanOrEqual(2);
});

test("Model without a window", () => {
  expect(compactionFor({ contextWindow: 0, maxTokens: 4000 }, 1)).toEqual(compactionFor(SMALL, 1));
  expect(shareOf({ contextWindow: 0, maxTokens: 4000 }, "status")).toBe(shareOf(SMALL, "status"));
});

test("dense text enlarges the answer room and shrinks what is kept", () => {
  const set = compactionFor(SMALL, 3.5);
  expect(set.reserveTokens).toBe(11314);
  expect(set.keepRecentTokens).toBe(1796);
});

test("a share is a percentage of the window, rounded down", () => {
  expect(shareOf(SMALL, "conversation")).toBe(3200);
  expect(shareOf({ contextWindow: 999, maxTokens: 1 }, "questions")).toBe(49);
  expect(SHARES).toEqual({
    questions: 5,
    conversation: 10,
    status: 10,
    notices: 5,
    input: 10,
    toolResult: 10,
    toolRound: 15,
    summary: 20,
    summaryUnrouted: 10,
  });
});

test("ASCII counts 3.5 characters a token and other text one", () => {
  expect(estimateTokens("a".repeat(35))).toBe(10);
  expect(estimateTokens("你".repeat(10))).toBe(10);
  expect(estimateTokens("")).toBe(0);
});

test("density is the highest ratio of the parts, at least 1", () => {
  expect(densityOf(["a".repeat(35), "你".repeat(35)])).toBe(3.5);
  expect(densityOf([""])).toBe(1);
  expect(densityOf([])).toBe(1);
});

describe("shorten", () => {
  test("a text that fits is returned as is", () => {
    const text = "a".repeat(350);
    expect(shorten(text, 100)).toBe(text);
  });

  test("a cut text keeps its start and end and names what was left out", () => {
    const text = Array.from({ length: 2000 }, (_, i) => `w${i} `).join("");
    const cut = shorten(text, 200);
    const [head = "", left, tail = ""] = cut.split(MARKER);
    expect(estimateTokens(cut)).toBeLessThanOrEqual(200);
    expect(estimateTokens(cut)).toBeGreaterThan(195);
    expect(text.startsWith(head)).toBe(true);
    expect(text.endsWith(tail)).toBe(true);
    expect(Number(left)).toBe(text.length - head.length - tail.length);
    expect(head.length / tail.length).toBeCloseTo(2, 1);
  });

  test("a cut never splits a surrogate pair", () => {
    const text = "😀".repeat(5000);
    for (let max = 0; max < 80; max++) {
      const cut = shorten(text, max);
      expect(cut.isWellFormed()).toBe(true);
      expect(estimateTokens(cut)).toBeLessThanOrEqual(max);
    }
    const cut = shorten(text, 80);
    expect(cut.startsWith("😀")).toBe(true);
    expect(cut.endsWith("😀")).toBe(true);
    expect(cut).toMatch(MARKER);
  });
});

describe("shortening several texts within one budget", () => {
  test("texts that fit together are unchanged", () => {
    expect(shortenEvenly(["a".repeat(70), "b"], 21)).toEqual(["a".repeat(70), "b"]);
  });

  test("a short text stays whole and the long ones share the rest evenly", () => {
    const [short, first, second] = shortenEvenly(
      ["short", "a".repeat(10_000), "b".repeat(20_000)],
      1002,
    );
    expect(short).toBe("short");
    const sizes = [first, second].map((text) => estimateTokens(text ?? ""));
    for (const size of sizes) {
      expect(size).toBeLessThanOrEqual(500);
      expect(size).toBeGreaterThan(495);
    }
  });
});
