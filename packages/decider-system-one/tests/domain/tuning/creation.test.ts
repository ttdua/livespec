import { expect, test } from "bun:test";
import { milestoneRecord, sessionRecord } from "../../testing/tuning-records.ts";
import { RUBRIC_VERSION } from "../../../src/domain/rubric.ts";
import {
  creationGapByRole,
  creationGapByVersion,
  creationPairs,
  loweredShare,
  raisedShare,
} from "../../../src/domain/tuning/creation.ts";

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

test("pairs only within one rubric version", () => {
  const records = [
    sessionRecord({ role: "main", sessionId: "x", effortScore: 0.2, rubricVersion: null }),
    milestoneRecord({ sessionId: "x", score: 1.4 }),
  ];
  expect(creationPairs(records)).toHaveLength(0);
});

test("gap per rubric version", () => {
  const records = [
    sessionRecord({ role: "main", sessionId: "a", effortScore: 0.2, rubricVersion: null }),
    milestoneRecord({ sessionId: "a", score: 1.4, rubricVersion: null }),
    sessionRecord({ role: "main", sessionId: "b", effortScore: 0.8 }),
    milestoneRecord({ sessionId: "b", score: 1.0 }),
  ];
  const gap = creationGapByVersion(creationPairs(records));
  expect(gap.map((g) => g.rubricVersion)).toEqual([0, RUBRIC_VERSION]);
  expect(gap[0]?.byRole.main).toBeCloseTo(1.2, 9);
  expect(gap[1]?.byRole.main).toBeCloseTo(0.2, 9);
});

test("a session decided twice gives one pair with the later creation score", () => {
  const records = [
    sessionRecord({ role: "main", sessionId: "x", effortScore: 0.2 }),
    sessionRecord({ role: "main", sessionId: "x", effortScore: 0.8 }),
    milestoneRecord({ sessionId: "x", score: 1.4 }),
  ];
  expect(creationPairs(records).map((p) => p.creationScore)).toEqual([0.8]);
});
