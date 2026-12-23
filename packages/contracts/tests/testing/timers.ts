import { describe, expect, test } from "bun:test";
import type { Timers } from "../../src/ports/timers/port.ts";

export type TimersSubject = {
  timers: Timers;
  /** Lets every armed timer that is due run before it resolves. */
  bringDue(): Promise<void>;
};

/** Behaviour every `Timers` must satisfy; run against each adapter and fake. */
export function describeTimersContract(
  label: string,
  setup: () => TimersSubject | Promise<TimersSubject>,
) {
  describe(`Timers contract: ${label}`, () => {
    test("A timer runs once", async () => {
      const { timers, bringDue } = await setup();
      let calls = 0;
      timers.setTimeout(() => {
        calls += 1;
      }, 0);
      await bringDue();
      await bringDue();
      expect(calls).toBe(1);
    });

    test("A cleared timer never runs", async () => {
      const { timers, bringDue } = await setup();
      let calls = 0;
      const handle = timers.setTimeout(() => {
        calls += 1;
      }, 0);
      timers.clearTimeout(handle);
      await bringDue();
      expect(calls).toBe(0);
    });

    test("Clearing nothing is harmless", async () => {
      const { timers, bringDue } = await setup();
      const calls = { a: 0, b: 0 };
      const handleA = timers.setTimeout(() => {
        calls.a += 1;
      }, 0);
      await bringDue();
      timers.setTimeout(() => {
        calls.b += 1;
      }, 0);
      timers.clearTimeout(undefined);
      timers.clearTimeout(handleA);
      await bringDue();
      expect([calls.a, calls.b]).toEqual([1, 1]);
    });
  });
}
