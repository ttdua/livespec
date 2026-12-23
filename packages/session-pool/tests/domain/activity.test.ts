import { describe, expect, test } from "bun:test";
import { appendActivity } from "../../src/domain/activity.ts";
import type { ActivityRow } from "../../src/domain/values.ts";

const at = new Date("2026-12-14T00:00:00Z");
const msg = (text: string) => ({ kind: "message" as const, text });
const row = (seq: number, kind: ActivityRow["kind"], text: string): ActivityRow => ({
  seq,
  kind,
  text,
  at,
});

describe("appendActivity", () => {
  test("the first update adds row 1", () => {
    expect(appendActivity(undefined, msg("a"), 1, { at })).toEqual({ add: row(1, "message", "a") });
  });
  test("consecutive messages of one turn merge", () => {
    const out = appendActivity(row(1, "message", "a"), msg("b"), 1, { at, lastTurn: 1 });
    expect(out).toEqual({ replace: row(1, "message", "ab") });
  });
  test("a message of a new turn starts a row", () => {
    const out = appendActivity(row(1, "message", "a"), msg("b"), 2, { at, lastTurn: 1 });
    expect(out).toEqual({ add: row(2, "message", "b") });
  });
  test("a message after a tool call starts a row", () => {
    const out = appendActivity(row(1, "tool-call", "x"), msg("b"), 1, { at, lastTurn: 1 });
    expect(out.add?.seq).toBe(2);
  });
  test("tool call, warning and permission add rows without secrets from arguments", () => {
    const last = row(3, "message", "a");
    const ctx = { at, lastTurn: 1 };
    expect(
      appendActivity(last, { kind: "tool-call", name: "grep", status: "completed" }, 1, ctx).add,
    ).toEqual(row(4, "tool-call", "grep completed"));
    expect(appendActivity(last, { kind: "warning", message: "careful" }, 1, ctx).add?.kind).toBe(
      "warning",
    );
    const p = appendActivity(
      last,
      {
        kind: "permission",
        tool: "Edit",
        toolKind: "edit",
        decision: "denied",
        reason: "outside-worktree",
      },
      1,
      ctx,
    );
    expect(p.add).toEqual(row(4, "permission", "Edit (edit) denied: outside-worktree"));
  });
  test("turn and exit updates are not shown", () => {
    const ctx = { at };
    expect(appendActivity(undefined, { kind: "turn-started", inputIds: [] }, 1, ctx)).toEqual({});
    expect(appendActivity(undefined, { kind: "exited", code: 0 }, 1, ctx)).toEqual({});
  });
});
