import { expect, test } from "bun:test";
import { milestoneRecord } from "../../testing/tuning-records.ts";
import {
  flipFlopShare,
  flipFlopShareAfter,
  nextMargin,
} from "../../../src/domain/tuning/margin.ts";
import { POLICY_SEED } from "../../../src/domain/tuning/policy.ts";
import type { Effort } from "@livespec/contracts";

const sequence = (levels: readonly Effort[], entry = "A", sessionId = "x") =>
  levels.map((level) => milestoneRecord({ sessionId, level, entry }));

/** 122 decisions in one session give 120 triples; 17 of them flip. */
function flippy(): readonly Effort[] {
  const levels: Effort[] = [];
  for (let i = 0; i < 122; i += 1) levels.push(i < 19 ? (i % 2 === 0 ? "low" : "high") : "medium");
  return levels;
}

test("Flip-flops raise the margin", () => {
  const records = sequence(flippy());
  const { share, count } = flipFlopShare(records, 500);
  expect(count).toBe(122);
  expect(share).toBeGreaterThan(POLICY_SEED.flipFlopMax);
  expect(share).toBeLessThan(15);
  expect(nextMargin(0.1, POLICY_SEED)).toBe(0.15);
});

test("Margin cap", () => {
  expect(nextMargin(0.3, POLICY_SEED)).toBe(0.3);
  expect(nextMargin(0.28, POLICY_SEED)).toBe(0.3);
});

test("margin rounding", () => {
  expect(nextMargin(0.1 + 0.05, POLICY_SEED)).toBe(0.2);
});

test("A→B→A counts, A→B→C does not", () => {
  expect(flipFlopShare(sequence(["low", "high", "low"]), 500).share).toBe(100);
  expect(flipFlopShare(sequence(["low", "high", "xhigh"]), 500).share).toBe(0);
  expect(flipFlopShare(sequence(["low", "low", "low"]), 500).share).toBe(0);
});

test("a rules decision inside a session's sequence is skipped and does not break triples", () => {
  const records = [
    ...sequence(["low"]),
    ...sequence(["xhigh"], "rules"),
    ...sequence(["high"]),
    ...sequence(["low"]),
  ];
  expect(flipFlopShare(records, 500)).toEqual({ share: 100, count: 3 });
});

test("triples are taken per session", () => {
  const records = [
    ...sequence(["low"], "A", "x"),
    ...sequence(["high"], "A", "y"),
    ...sequence(["low"], "A", "x"),
  ];
  expect(flipFlopShare(records, 500).share).toBe(0);
});

test("the window keeps the latest decisions; share after an instant counts later ones", () => {
  const records = sequence(["low", "high", "low", "high", "high", "high"]);
  expect(flipFlopShare(records, 3).count).toBe(3);
  const cut = records[2]?.occurredAt ?? new Date(0);
  expect(flipFlopShareAfter(records, cut).count).toBe(3);
});

test("an effort record without triggers is ignored", () => {
  const bare = milestoneRecord({ sessionId: "x", level: "low", triggers: [] });
  expect(flipFlopShare([bare], 500).count).toBe(0);
});
