import { describe, expect, test } from "bun:test";
import { idOf, type Priority } from "@livespec/contracts";
import {
  launchTier,
  nextToServe,
  warmUntilOf,
  type SlotOrder,
  type Waiting,
} from "../../src/domain/schedule.ts";

const now = new Date("2026-12-14T12:00:00Z");
const ago = (min: number) => new Date(now.getTime() - min * 60_000);
const s = (n: string) => idOf("session", n);

type OrderOver = { tier?: 1 | 2 | 3; priority?: Priority; startedMin?: number; paused?: boolean };
const order = (o: OrderOver): SlotOrder => ({
  tier: o.tier ?? 1,
  priority: o.priority ?? "normal",
  subjectStart: ago(o.startedMin ?? 10),
  paused: o.paused ?? false,
});

const wake = (n: string, requestedMin: number, o: OrderOver = {}, warmUntil?: Date): Waiting => ({
  kind: "wake",
  sessionId: s(n),
  requestedAt: ago(requestedMin),
  order: order({ ...o, tier: 1 }),
  ...(warmUntil === undefined ? {} : { warmUntil }),
});
const launch = (n: string, o: OrderOver = {}, requestedMin = 1): Waiting => ({
  kind: "launch",
  sessionId: s(n),
  requestedAt: ago(requestedMin),
  order: order(o),
});
const id = (w: Waiting | undefined) => w?.sessionId;
const first = (...w: Waiting[]) => id(nextToServe(w, now));

describe("nextToServe", () => {
  test("nothing waiting gives nothing", () => {
    expect(nextToServe([], now)).toBeUndefined();
  });
  test("Wake goes before a launch of the same order", () => {
    expect(first(launch("l"), wake("w", 1))).toBe(s("w"));
  });
  test("a wake of a later subject does not beat a launch of an earlier one in the same tier", () => {
    expect(first(launch("l", { startedMin: 60 }), wake("w", 1, { startedMin: 5 }))).toBe(s("l"));
  });
  test("Warm cache goes first", () => {
    const cold = wake("cold", 10, {}, warmUntilOf(ago(40)));
    const hot = wake("hot", 1, {}, warmUntilOf(ago(5)));
    expect(first(cold, hot)).toBe(s("hot"));
  });
  test("warm horizon is 30 minutes", () => {
    expect(warmUntilOf(ago(0)).getTime() - now.getTime()).toBe(30 * 60_000);
  });
  test("equally warm wakes go oldest request first", () => {
    expect(first(wake("b", 1), wake("a", 5))).toBe(s("a"));
  });
  test("Priority orders a tier", () => {
    const a = launch("a", { priority: "normal", startedMin: 60 });
    const b = launch("b", { priority: "urgent", startedMin: 1 });
    expect(first(a, b)).toBe(s("b"));
    expect(first(launch("l", { priority: "low" }), launch("h", { priority: "high" }))).toBe(s("h"));
  });
  test("same priority goes by subject start", () => {
    expect(first(launch("b", { startedMin: 1 }), launch("a", { startedMin: 9 }))).toBe(s("a"));
  });
  test("Running change goes before a new change", () => {
    const x = launch("x", { tier: 1, startedMin: 60 });
    const z = launch("z", { tier: 1, startedMin: 30 });
    const w = launch("w", { tier: 2, startedMin: 50 });
    const y = launch("y", { tier: 3, startedMin: 5, priority: "urgent" });
    const list = [y, w, z, x];
    const served: string[] = [];
    for (let rest = list; rest.length > 0;) {
      const next = nextToServe(rest, now);
      if (next === undefined) break;
      served.push(next.sessionId);
      rest = rest.filter((r) => r !== next);
    }
    expect(served).toEqual([s("x"), s("z"), s("w"), s("y")]);
  });
  test("a tier beats priority", () => {
    expect(
      first(
        launch("n", { tier: 3, priority: "urgent" }),
        launch("r", { tier: 1, priority: "low" }),
      ),
    ).toBe(s("r"));
  });
  test("Paused change waits", () => {
    const held = launch("held", { paused: true, priority: "urgent" });
    expect(first(held)).toBeUndefined();
    expect(first(held, launch("other", { tier: 3 }))).toBe(s("other"));
    expect(first(held, wake("w", 1, { paused: true }))).toBe(s("w"));
  });
  test("equal keys go by request time, then session id", () => {
    expect(first(launch("b", {}, 1), launch("a", {}, 5))).toBe(s("a"));
    expect(first(launch("b", {}, 3), launch("a", {}, 3))).toBe(s("a"));
  });
});

describe("launchTier", () => {
  test("a subagent of a running subject is tier 1", () => {
    expect(launchTier({ role: "reviewer", generation: null, subjectLive: true })).toBe(1);
  });
  test("a replacement main session is tier 2", () => {
    expect(launchTier({ role: "main", generation: 2, subjectLive: true })).toBe(2);
    expect(launchTier({ role: "shaping", generation: 3, subjectLive: false })).toBe(2);
  });
  test("a first main or new Shaping session is tier 3", () => {
    expect(launchTier({ role: "main", generation: 1, subjectLive: false })).toBe(3);
    expect(launchTier({ role: "shaping", generation: 1, subjectLive: false })).toBe(3);
  });
  test("a subagent without a live main session is tier 3", () => {
    expect(launchTier({ role: "scout", generation: null, subjectLive: false })).toBe(3);
  });
});
