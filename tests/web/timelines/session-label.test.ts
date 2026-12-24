import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { Survey } from "@livespec/scouts";
import type { SessionView } from "@livespec/session-pool/server";
import {
  sessionLabel,
  type SessionFacts,
} from "../../../apps/web/src/lib/features/timelines/domain.ts";
import { at, attemptOf, receipt, roundOf, sessionOf, unitOf, unitSubject } from "./support.ts";

/** Compile-time guard: what the pool lists is what the domain reads. */
export const fromPool = (view: SessionView): SessionFacts => view;

export const surveyOf = (id: string, task: string): Survey => ({
  id: idOf("session", id),
  taskId: "scout-internal",
  projectId: idOf("project", "p1"),
  subject: { kind: "change", changeId: idOf("change", "per-ip-cap") },
  dispatcher: idOf("session", "m"),
  task,
  findings: [],
  state: { kind: "open" },
  version: 1,
  openedAt: at(1),
});

const receipts = [
  receipt("start", 1, 1, { sessionId: idOf("session", "impl") }),
  receipt("start", 2, 2, { sessionId: idOf("session", "m") }),
];
const units = [unitOf("u1", "client-ip", { receipts })];
const rounds = [
  roundOf("r1", 3, { subject: unitSubject("u1"), reviewerSession: idOf("session", "rev") }),
  roundOf("r2", 4, { reviewerSession: idOf("session", "whole") }),
];
const surveys = [surveyOf("sc", "\nSurvey the rate limiter\nand its callers")];
const attempts = [attemptOf("next", 5)];
const label = (id: string, role: SessionFacts["role"]) =>
  sessionLabel(sessionOf(id, { role }), units, rounds, surveys, attempts);

test("Labels of sessions", () => {
  expect(label("m", "main")).toBe("main");
  expect(label("impl", "implementer")).toBe("implementer · client-ip");
  expect(label("sc", "scout")).toBe("scout · Survey the rate limiter");
});

test("the successor of an implementer keeps the unit of their task", () => {
  const successor = sessionOf("after-restart", { role: "implementer", taskId: "task-of-next" });
  expect(sessionLabel(successor, units, rounds, surveys, attempts)).toBe("implementer · client-ip");
});

test("an implementer without a receipt is named by the unit it was opened for", () => {
  expect(label("next", "implementer")).toBe("implementer · client-ip");
});

test("a chip in a scout's task reads as its label", () => {
  const survey = surveyOf("sc", "Survey @[the limiter](ref:change/c1@3)\nand more");
  expect(sessionLabel(sessionOf("sc", { role: "scout" }), [], [], [survey], [])).toBe(
    "scout · Survey the limiter",
  );
});

test("a reviewer is labelled with the unit it reviewed, if any", () => {
  expect(label("rev", "reviewer")).toBe("reviewer · client-ip");
  expect(label("whole", "reviewer")).toBe("reviewer");
});

test("a session that nothing names is its role", () => {
  expect(label("x", "scout")).toBe("scout");
  expect(label("x", "verifier")).toBe("verifier");
});
