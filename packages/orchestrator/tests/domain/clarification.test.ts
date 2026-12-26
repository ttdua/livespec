import { expect, test } from "bun:test";
import type { ChangeId, ShapingId } from "@livespec/contracts";
import {
  chosenIndex,
  isOpen,
  sameTarget,
  type ChatQuestion,
  type RedirectTarget,
} from "../../src/domain/clarification.ts";

const attach = (id: string): RedirectTarget => ({ decision: "attach", changeId: id as ChangeId });
const shape = (id: string): RedirectTarget => ({ decision: "shape", shapingId: id as ShapingId });
const titled = (title: string): RedirectTarget => ({ decision: "shape", title });
const reply: RedirectTarget = { decision: "reply" };

const question: ChatQuestion = { messageId: "msg-1", attempt: 2, choices: [attach("c1"), reply] };
const record = (redirects: number, decision = "reply") => ({
  redirects: Array.from({ length: redirects }),
  current: { decision },
});

test("targets are the same per decision", () => {
  expect(sameTarget(reply, { decision: "reply" })).toBe(true);
  expect(sameTarget(attach("c1"), attach("c1"))).toBe(true);
  expect(sameTarget(attach("c1"), attach("c2"))).toBe(false);
  expect(sameTarget(shape("sh-1"), shape("sh-1"))).toBe(true);
  expect(sameTarget(shape("sh-1"), shape("sh-2"))).toBe(false);
  expect(sameTarget(titled("Limits"), titled("Limits"))).toBe(true);
  expect(sameTarget(titled("Limits"), titled("Logins"))).toBe(false);
  expect(sameTarget(titled("sh-1"), shape("sh-1"))).toBe(false);
  expect(sameTarget(shape("sh-1"), titled("sh-1"))).toBe(false);
  expect(sameTarget(reply, attach("c1"))).toBe(false);
});

test("a question is open only at its attempt, on a reply, and not withdrawn", () => {
  expect(isOpen(question, record(0))).toBe(true);
  expect(isOpen(question, undefined)).toBe(false);
  expect(isOpen(question, record(1))).toBe(false);
  expect(isOpen(question, record(0, "attach"))).toBe(false);
  expect(isOpen({ ...question, withdrawn: true }, record(0))).toBe(false);
});

test("the chosen index is that of the settled target among the choices", () => {
  const settled = (target: RedirectTarget): ChatQuestion => ({
    ...question,
    settled: { target, by: "user", done: true },
  });
  expect(chosenIndex(question)).toBeUndefined();
  expect(chosenIndex(settled(reply))).toBe(1);
  expect(chosenIndex(settled(attach("c9")))).toBeUndefined();
});
