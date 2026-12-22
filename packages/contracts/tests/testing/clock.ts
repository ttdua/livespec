import { describe, expect, test } from "bun:test";
import type { Clock } from "../../src/ports/clock/port.ts";

export type ClockSubject = { clock: Clock };

/** Behaviour every `Clock` must satisfy; run against each adapter and fake. */
export function describeClockContract(
  label: string,
  setup: () => ClockSubject | Promise<ClockSubject>,
) {
  describe(`Clock contract: ${label}`, () => {
    test("time does not go backwards", async () => {
      const { clock } = await setup();
      const first = clock.now();
      const second = clock.now();
      expect(second.getTime()).toBeGreaterThanOrEqual(first.getTime());
    });

    test("returned dates are independent", async () => {
      const { clock } = await setup();
      const first = clock.now();
      first.setFullYear(1970);
      expect(clock.now().getFullYear()).not.toBe(1970);
    });
  });
}
