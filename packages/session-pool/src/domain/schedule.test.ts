import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { nextToServe, warmUntilOf, type Waiting } from "./schedule.ts";

const now = new Date("2026-12-14T12:00:00Z");
const ago = (min: number) => new Date(now.getTime() - min * 60_000);
const s = (n: string) => idOf("session", n);

const wake = (n: string, requestedMin: number, warmUntil?: Date): Waiting => ({
  kind: "wake",
  sessionId: s(n),
  requestedAt: ago(requestedMin),
  ...(warmUntil === undefined ? {} : { warmUntil }),
});
const launch = (
  n: string,
  priority: "urgent" | "high" | "normal" | "low",
  startedMin: number,
  changeId = n,
): Waiting => ({
  kind: "launch",
  sessionId: s(n),
  requestedAt: ago(1),
  order: {
    subject: "change",
    priority,
    startedAt: ago(startedMin),
    changeId: idOf("change", changeId),
  },
});
const shaping = (n: string, requestedMin: number): Waiting => ({
  kind: "launch",
  sessionId: s(n),
  requestedAt: ago(requestedMin),
  order: { subject: "shaping" },
});
const id = (w: Waiting | undefined) => w?.sessionId;

describe("nextToServe", () => {
  test("nothing waiting gives nothing", () => {
    expect(nextToServe([], now)).toBeUndefined();
  });
  test("Wake goes before a launch", () => {
    expect(id(nextToServe([launch("l", "urgent", 10), wake("w", 1)], now))).toBe(s("w"));
  });
  test("Warm cache goes first", () => {
    const cold = wake("cold", 10, warmUntilOf(ago(40)));
    const hot = wake("hot", 1, warmUntilOf(ago(5)));
    expect(id(nextToServe([cold, hot], now))).toBe(s("hot"));
  });
  test("warm horizon is 30 minutes", () => {
    expect(warmUntilOf(ago(0)).getTime() - now.getTime()).toBe(30 * 60_000);
  });
  test("equally warm wakes go oldest request first", () => {
    expect(id(nextToServe([wake("b", 1), wake("a", 5)], now))).toBe(s("a"));
  });
  test("launches go by priority", () => {
    expect(id(nextToServe([launch("n", "normal", 10), launch("u", "urgent", 1)], now))).toBe(
      s("u"),
    );
  });
  test("same priority goes by start time", () => {
    expect(id(nextToServe([launch("b", "high", 1), launch("a", "high", 9)], now))).toBe(s("a"));
  });
  test("same start goes by change id", () => {
    const a = launch("x", "high", 5, "c-a");
    const b = launch("y", "high", 5, "c-b");
    expect(id(nextToServe([b, a], now))).toBe(s("x"));
  });
  test("Shaping goes after changes, oldest first", () => {
    const list = [shaping("s2", 1), shaping("s1", 9), launch("c", "low", 1)];
    expect(id(nextToServe(list, now))).toBe(s("c"));
    expect(id(nextToServe(list.slice(0, 2), now))).toBe(s("s1"));
  });
});
