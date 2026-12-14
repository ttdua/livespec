import { expect, test } from "bun:test";
import { milestoneRecord, sessionRecord } from "../../testing/tuning-records.ts";
import { creationGapByRole, creationPairs, loweredShare, raisedShare } from "./creation.ts";

test("a main session created at 0.2 and first at 1.4 counts as raised with gap 1.2", () => {
  const records = [
    sessionRecord({ role: "main", sessionId: "x", effortScore: 0.2 }),
    milestoneRecord({ sessionId: "x", score: 1.4 }),
  ];
  const pairs = creationPairs(records);
  expect(pairs).toHaveLength(1);
  expect(pairs[0]).toMatchObject({ creationLevel: "low", firstLevel: "high" });
  expect(raisedShare(pairs)).toBe(100);
  expect(loweredShare(pairs)).toBe(0);
  expect(creationGapByRole(pairs)["main"]).toBeCloseTo(1.2, 9);
});

test("subagents are excluded", () => {
  const records = [
    sessionRecord({ role: "implementer", sessionId: "x", effortScore: 0.2 }),
    milestoneRecord({ sessionId: "x", score: 1.4 }),
  ];
  expect(creationPairs(records)).toHaveLength(0);
  expect(raisedShare([])).toBeUndefined();
});

test("a session without a scored first milestone gives no pair", () => {
  const records = [
    sessionRecord({ role: "shaping", sessionId: "x", effortScore: 0.2 }),
    milestoneRecord({ sessionId: "x", entry: "rules" }),
  ];
  expect(creationPairs(records)).toHaveLength(0);
});
