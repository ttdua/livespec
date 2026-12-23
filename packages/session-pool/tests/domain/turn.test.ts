import { describe, expect, test } from "bun:test";
import type { SessionUpdate } from "@livespec/contracts";
import { advanceTurn, startTurn } from "../../src/domain/turn.ts";
import type { TurnRecord } from "../../src/domain/turn-record.ts";

const at0 = new Date("2026-12-15T10:00:00Z");
const later = (minutes: number) => new Date(at0.getTime() + minutes * 60_000);

const fold = (turn: TurnRecord, ...us: SessionUpdate[]) =>
  us.reduce((t, u) => advanceTurn(t, u, at0), turn);
const run = (...us: SessionUpdate[]) => fold(startTurn(1, at0), ...us);

const message = (text: string): SessionUpdate => ({ kind: "message", text });
const call = (status: "started" | "completed" | "failed"): SessionUpdate => ({
  kind: "tool-call",
  name: "t",
  status,
});
const warning = (text: string): SessionUpdate => ({ kind: "warning", message: text });
const end = (reason: "completed" | "interrupted" | "failed" = "completed"): SessionUpdate => ({
  kind: "turn-ended",
  reason,
  usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
});

describe("turn record", () => {
  test("Turn counts its tool calls", () => {
    expect(run(call("completed"), call("failed"), call("failed"), end())).toMatchObject({
      seq: 1,
      state: "completed",
      toolCalls: 3,
      failedToolCalls: 2,
    });
  });

  test("Started call changes no count", () => {
    const turn = startTurn(1, at0);
    const after = fold(turn, call("started"));
    expect(after).toBe(turn);
    expect(after.toolCalls).toBe(0);
  });

  test("Messages, warnings and permissions change nothing", () => {
    const turn = startTurn(1, at0);
    const after = fold(turn, message("Reading"), warning("context was lost"), {
      kind: "permission",
      tool: "rm-tool",
      toolKind: "execute",
      decision: "denied",
      reason: "role-read-only",
    });
    expect(after).toBe(turn);
  });

  test("An ended turn takes no update", () => {
    const ended = fold(startTurn(1, at0), end());
    expect(fold(ended, message("late"), call("failed"))).toBe(ended);
  });

  test("Turn end states", () => {
    expect(run(end("interrupted")).state).toBe("interrupted");
    expect(run(end("failed")).state).toBe("failed");
  });

  test("The instant is the last recorded change", () => {
    const called = advanceTurn(startTurn(1, at0), call("completed"), later(1));
    expect(called.at).toEqual(later(1));
    const writing = advanceTurn(called, message("Done."), later(2));
    expect(writing.at).toEqual(later(1));
    expect(advanceTurn(writing, end(), later(3)).at).toEqual(later(3));
  });
});
