import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import type { SessionView } from "@livespec/session-pool/server";
import {
  sessionLabel,
  type SessionFacts,
} from "../../../apps/web/src/lib/features/timelines/domain.ts";
import {
  at,
  attemptOf,
  receipt,
  roundOf,
  sessionOf,
  surveyOf,
  unitOf,
  unitSubject,
} from "./support.ts";

/** Compile-time guard: what the pool lists is what the domain reads. */
export const fromPool = (view: SessionView): SessionFacts => view;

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
const sources = { units, rounds, surveys, attempts, sessions: [] };
const succeeded = (id: string, role: SessionFacts["role"]) => [
  sessionOf(id, { role, state: "failed" }),
  sessionOf(`${id}-again`, { role, taskId: `task-of-${id}`, createdAt: at(6) }),
];
const label = (id: string, role: SessionFacts["role"]) =>
  sessionLabel(sessionOf(id, { role }), sources);

test("Labels of sessions", () => {
  expect(label("m", "main")).toBe("main");
  expect(label("impl", "implementer")).toBe("implementer · client-ip");
  expect(label("sc", "scout")).toBe("scout · Survey the rate limiter");
});

test("the successor of an implementer keeps the unit of their task", () => {
  const successor = sessionOf("after-restart", { role: "implementer", taskId: "task-of-next" });
  expect(sessionLabel(successor, sources)).toBe("implementer · client-ip");
});

test("the successor of a scout keeps the first line of their task", () => {
  const sessions = succeeded("sc", "scout");
  expect(sessions.map((s) => sessionLabel(s, { ...sources, sessions }))).toEqual([
    "scout · Survey the rate limiter",
    "scout · Survey the rate limiter",
  ]);
});

test("the successor of a reviewer keeps the unit of their round", () => {
  const sessions = succeeded("rev", "reviewer");
  expect(sessions.map((s) => sessionLabel(s, { ...sources, sessions }))).toEqual([
    "reviewer · client-ip",
    "reviewer · client-ip",
  ]);
});

test("an implementer without a receipt is named by the unit it was opened for", () => {
  expect(label("next", "implementer")).toBe("implementer · client-ip");
});

test("a chip in a scout's task reads as its label", () => {
  const survey = surveyOf("sc", "Survey @[the limiter](ref:change/c1@3)\nand more");
  expect(
    sessionLabel(sessionOf("sc", { role: "scout" }), {
      units: [],
      rounds: [],
      surveys: [survey],
      attempts: [],
      sessions: [],
    }),
  ).toBe("scout · Survey the limiter");
});

test("a reviewer is labelled with the unit it reviewed, if any", () => {
  expect(label("rev", "reviewer")).toBe("reviewer · client-ip");
  expect(label("whole", "reviewer")).toBe("reviewer");
});

test("a session that nothing names is its role", () => {
  expect(label("x", "scout")).toBe("scout");
  expect(label("x", "verifier")).toBe("verifier");
});
