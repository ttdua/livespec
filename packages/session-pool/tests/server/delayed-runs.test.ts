import { describe, expect, test } from "bun:test";
import { createDelayedRuns } from "../../src/server/delayed-runs.ts";
import { manualTimers } from "../testing/index.ts";

function setup() {
  const timers = manualTimers();
  return { timers, runs: createDelayedRuns<string>(timers), ran: [] as string[] };
}

describe("createDelayedRuns", () => {
  test("a run fires once after its delay", () => {
    const { timers, runs, ran } = setup();
    runs.arm("a", 10, () => ran.push("a"));
    timers.tick(9);
    expect(ran).toEqual([]);
    timers.tick(1);
    expect(ran).toEqual(["a"]);
    timers.tick(100);
    expect(ran).toEqual(["a"]);
  });

  test("arming again replaces the waiting run", () => {
    const { timers, runs, ran } = setup();
    runs.arm("a", 10, () => ran.push("first"));
    runs.arm("a", 10, () => ran.push("second"));
    expect(timers.pending()).toBe(1);
    timers.tick(10);
    expect(ran).toEqual(["second"]);
  });

  test("keys do not affect each other", () => {
    const { timers, runs, ran } = setup();
    runs.arm("a", 10, () => ran.push("a"));
    runs.arm("b", 10, () => ran.push("b"));
    runs.cancel("a");
    timers.tick(10);
    expect(ran).toEqual(["b"]);
  });

  test("a run may arm its key again", () => {
    const { timers, runs, ran } = setup();
    runs.arm("a", 10, () => {
      ran.push("first");
      runs.arm("a", 10, () => ran.push("second"));
    });
    timers.tick(10);
    expect(timers.pending()).toBe(1);
    timers.tick(10);
    expect(ran).toEqual(["first", "second"]);
  });

  test("a run armed by a firing run can still be cancelled", () => {
    const { timers, runs } = setup();
    runs.arm("a", 10, () => runs.arm("a", 10, () => undefined));
    timers.tick(10);
    runs.cancel("a");
    expect(timers.pending()).toBe(0);
  });

  test("dispose cancels all and arms nothing later", () => {
    const { timers, runs, ran } = setup();
    runs.arm("a", 10, () => ran.push("a"));
    runs.arm("b", 10, () => ran.push("b"));
    runs.dispose();
    expect(timers.pending()).toBe(0);
    runs.arm("a", 10, () => ran.push("late"));
    expect(timers.pending()).toBe(0);
    timers.tick(10);
    expect(ran).toEqual([]);
  });
});
