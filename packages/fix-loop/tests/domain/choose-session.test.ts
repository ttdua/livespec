import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { chooseSession, type SessionQuestion } from "../../src/domain/choose-session.ts";
import { MODEL, SESSION, attemptOf, loopSession } from "../testing/builders.ts";

const OLD = idOf("session", "s-old");
const pin = { model: MODEL, effort: "high" as const };
const open = (patch: Record<string, unknown> = {}) => ({
  kind: "open" as const,
  highestEffort: false,
  roundFour: false,
  ...patch,
});
const reuse = (round: number, highestEffort = false) => ({
  kind: "reuse" as const,
  attempt: attemptOf({ round }),
  highestEffort,
});
const at = (
  round: number,
  attemptRound: number | undefined,
  patch: Partial<SessionQuestion> = {},
): SessionQuestion => ({
  round,
  budgetFrom: 0,
  attempts: attemptRound === undefined ? [] : [attemptOf({ round: attemptRound })],
  ...(attemptRound === undefined ? {} : { latest: loopSession() }),
  usable: attemptRound !== undefined,
  ...patch,
});
const closed = { latest: loopSession({ state: "closed" }), usable: false };

const rows: [string, SessionQuestion, unknown][] = [
  ["no session", at(1, undefined), open()],
  [
    "round 4 without any session opens the round-4 session",
    at(4, undefined),
    open({ roundFour: true }),
  ],
  [
    "round 5 without any session opens the round-4 session at max",
    at(5, undefined),
    open({ pin: { effort: "max" }, highestEffort: true, roundFour: true }),
  ],
  ["round 2 reuses", at(2, 1), reuse(1)],
  ["round 3 reuses", at(3, 2), reuse(2)],
  ["round 2 with a closed session pins model and effort", at(2, 1, closed), open({ pin })],
  [
    "a session that cannot be reattached is closed",
    at(2, 1, { latest: loopSession({ state: "resting" }), usable: false }),
    open({ pin, close: SESSION }),
  ],
  [
    "round 4 after round 3 opens the round-4 session",
    at(4, 3),
    open({ roundFour: true, close: SESSION }),
  ],
  ["round 4 again keeps its own session", at(4, 4), reuse(4)],
  ["round 4 again with a lost session pins its model", at(4, 4, closed), open({ pin })],
  ["round 5 reuses at the highest effort", at(5, 4), reuse(4, true)],
  ["round 7 stays in the round-4 session", at(7, 6), reuse(6, true)],
  [
    "round 5 with a lost session pins its model",
    at(5, 5, closed),
    open({ pin: { model: MODEL, effort: "max" }, highestEffort: true }),
  ],
  [
    "round 5 when no round from 4 on opened a session",
    at(5, 3),
    open({ pin: { effort: "max" }, highestEffort: true, roundFour: true, close: SESSION }),
  ],
  [
    "round 4 whose session never got a model is still the round-4 session",
    at(4, 4, { latest: { id: SESSION, state: "failed" }, usable: false }),
    open({ roundFour: true }),
  ],
  [
    "round 1 of a restarted budget closes the old session",
    at(1, undefined, {
      budgetFrom: 9,
      attempts: [attemptOf({ round: 5, sessionId: OLD })],
      latest: loopSession({ id: OLD, state: "resting" }),
    }),
    open({ close: OLD }),
  ],
  [
    "a session without a model gives no pin",
    at(2, 1, { latest: { id: SESSION, state: "failed" }, usable: false }),
    open(),
  ],
];

describe("chooseSession", () => {
  test.each(rows)("%s", (_name, question, expected) => {
    expect(chooseSession(question)).toEqual(expected as ReturnType<typeof chooseSession>);
  });

  test("the newest attempt of the budget is the one reused", () => {
    const newest = attemptOf({ round: 2, sessionId: OLD });
    const choice = chooseSession(at(3, 1, { attempts: [newest, attemptOf({ round: 1 })] }));
    expect(choice).toEqual({ kind: "reuse", attempt: newest, highestEffort: false });
  });
});
