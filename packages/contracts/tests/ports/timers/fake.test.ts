import { describe, expect, test } from "bun:test";
import { describeTimersContract } from "../../testing/timers.ts";
import { ManualTimers } from "./fake.ts";

describeTimersContract("ManualTimers", () => {
  const timers = new ManualTimers();
  return { timers, bringDue: async () => void timers.runPending() };
});

describe("ManualTimers", () => {
  test("Manual timers run only when told", () => {
    const timers = new ManualTimers();
    const order: string[] = [];
    timers.setTimeout(() => order.push("a"), 10_000);
    timers.setTimeout(() => order.push("b"), 5);
    expect(timers.pending()).toBe(2);
    expect(order).toEqual([]);
    expect(timers.runPending()).toBe(2);
    expect(order).toEqual(["a", "b"]);
    expect(timers.pending()).toBe(0);
  });
});
