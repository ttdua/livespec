import { describe, expect, test } from "bun:test";
import { describeClockContract } from "../../testing/clock.ts";
import { ManualClock } from "./fake.ts";

describeClockContract("ManualClock", () => ({
  clock: new ManualClock(new Date("2026-01-01T00:00:00Z")),
}));

describe("ManualClock", () => {
  test("manual clock moves only when told", () => {
    const clock = new ManualClock(new Date("2026-01-01T00:00:00Z"));
    expect(clock.now().toISOString()).toBe("2026-01-01T00:00:00.000Z");
    clock.advance(1500);
    expect(clock.now().toISOString()).toBe("2026-01-01T00:00:01.500Z");
  });

  test("set jumps to the given instant", () => {
    const clock = new ManualClock(new Date("2026-01-01T00:00:00Z"));
    clock.set(new Date("2030-06-15T12:00:00Z"));
    expect(clock.now().toISOString()).toBe("2030-06-15T12:00:00.000Z");
  });
});
