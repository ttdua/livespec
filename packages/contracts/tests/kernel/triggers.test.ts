import { expect, test } from "bun:test";
import {
  EFFORT_TRIGGER_KINDS,
  MILESTONE_KINDS,
  isMilestoneKind,
} from "../../src/kernel/triggers.ts";

test("trigger kinds are the seven kinds in order", () => {
  expect([...EFFORT_TRIGGER_KINDS]).toEqual([
    "phase",
    "gate",
    "answer",
    "chat",
    "instruction",
    "ci-failed",
    "review-comment",
  ]);
});

test("milestone kinds are the first three", () => {
  expect([...MILESTONE_KINDS]).toEqual(["phase", "gate", "answer"]);
});

test("isMilestoneKind is true only for milestones", () => {
  expect(EFFORT_TRIGGER_KINDS.filter(isMilestoneKind)).toEqual(["phase", "gate", "answer"]);
  expect(isMilestoneKind("chat")).toBe(false);
  expect(isMilestoneKind("ci-failed")).toBe(false);
});
