import { describe, expect, test } from "bun:test";
import type { SessionUpdate } from "@livespec/contracts";
import { advanceTurn, startTurn, type OpenTurn } from "../../src/domain/turn.ts";

const at0 = new Date("2026-12-15T10:00:00Z");
const later = (minutes: number) => new Date(at0.getTime() + minutes * 60_000);
const ctx = { at: at0, filter: { secrets: ["s3cret"], scrub: (text: string) => text } };

const fold = (turn: OpenTurn, ...us: SessionUpdate[]) =>
  us.reduce((t, u) => advanceTurn(t, u, ctx), turn);
const run = (...us: SessionUpdate[]) => fold(startTurn(1, at0), ...us).record;
const reportOf = (...us: SessionUpdate[]) => run(...us).report?.text;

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
    expect(after.record).toBe(turn.record);
    expect(after.record.toolCalls).toBe(0);
  });

  test("A message chunk stores nothing", () => {
    const turn = startTurn(1, at0);
    expect(fold(turn, message("Reading")).record).toBe(turn.record);
  });

  test("An ended turn takes no update", () => {
    const ended = fold(startTurn(1, at0), end());
    expect(fold(ended, message("late"), call("failed"))).toBe(ended);
  });

  test("The instant is the last recorded change", () => {
    const at = (turn: OpenTurn, u: SessionUpdate, minutes: number) =>
      advanceTurn(turn, u, { ...ctx, at: later(minutes) });
    const called = at(startTurn(1, at0), call("completed"), 1);
    expect(called.record.at).toEqual(later(1));
    const writing = at(called, message("Done."), 2);
    expect(writing.record.at).toEqual(later(1));
    expect(at(writing, end(), 3).record.at).toEqual(later(3));
  });

  test("Secret split between chunks is masked", () => {
    expect(reportOf(message("The key is s3c"), message("ret, use it."), end())).toBe(
      "The key is ***, use it.",
    );
  });

  test("Permission and warning texts are not reported", () => {
    const record = run(
      {
        kind: "permission",
        tool: "rm-tool",
        toolKind: "execute",
        decision: "denied",
        reason: "role-read-only",
      },
      warning("context was lost"),
      message("Done."),
      end(),
    );
    expect(record.report?.text).toBe("Done.");
    expect(JSON.stringify(record)).not.toMatch(/rm-tool|context was lost/);
  });
});

describe("agent report of a turn", () => {
  test("Last complete message is the report", () => {
    expect(
      run(
        message("Reading the schema."),
        call("started"),
        call("completed"),
        message("The index is missing."),
        end(),
      ).report,
    ).toEqual({ text: "The index is missing.", cut: false });
  });

  test("Finished call does not split a message", () => {
    expect(
      reportOf(
        call("started"),
        message("The index "),
        call("completed"),
        message("is missing."),
        end(),
      ),
    ).toBe("The index is missing.");
  });

  test("Unfinished message is not used", () => {
    expect(
      reportOf(
        message("First try failed."),
        call("started"),
        call("failed"),
        message("The next step is"),
        end("interrupted"),
      ),
    ).toBe("First try failed.");
  });

  test("Message cut by a reported token limit is not used", () => {
    expect(
      reportOf(
        message("First try failed."),
        call("started"),
        call("failed"),
        message("The next step is"),
        warning("stopped: token limit"),
        message(" to"),
        end(),
      ),
    ).toBe("First try failed.");
  });

  test("Message with nothing left keeps the earlier report", () => {
    expect(
      reportOf(
        message("Checking the logs."),
        call("started"),
        call("completed"),
        message("```\nERROR 42\n```"),
        end(),
      ),
    ).toBe("Checking the logs.");
  });

  test("Fence in an unused message still counts", () => {
    expect(
      reportOf(
        message("Log:\n```"),
        warning("notice"),
        call("started"),
        message("ERROR 42\n```\nTrying again."),
        end(),
      ),
    ).toBeUndefined();
  });

  test("Block split by a tool call stays removed", () => {
    expect(
      reportOf(
        message("Log:\n```"),
        call("started"),
        message("ERROR 42\n```\nTrying again."),
        end(),
      ),
    ).toBe("Log:");
  });

  test("Forgotten closing fence hides the next messages", () => {
    expect(
      reportOf(message("```"), call("started"), message("Now:\n```\nERROR 42\n```\nDone."), end()),
    ).toBeUndefined();
  });
});
