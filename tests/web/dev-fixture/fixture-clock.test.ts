import { describe, expect, test } from "bun:test";
import { createFixtureClock } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-clock.ts";

describe("fixture clock", () => {
  test("advance moves now() by the given milliseconds relative to wall time", () => {
    const clock = createFixtureClock();
    clock.advance(2);
    const wall = Date.now();
    const shown = clock.now().getTime();
    expect(shown - wall).toBeGreaterThanOrEqual(2 - 1);
    expect(shown - wall).toBeLessThan(2 + 50);
  });

  test("advance accumulates", () => {
    const clock = createFixtureClock();
    clock.advance(1000);
    clock.advance(1000);
    expect(clock.now().getTime() - Date.now()).toBeGreaterThan(1900);
  });

  test("reset sets the offset back to 0", () => {
    const clock = createFixtureClock();
    clock.advance(5000);
    clock.reset();
    expect(Math.abs(clock.now().getTime() - Date.now())).toBeLessThan(50);
  });

  test("returned dates are independent", () => {
    const clock = createFixtureClock();
    const a = clock.now();
    a.setTime(0);
    expect(clock.now().getTime()).toBeGreaterThan(0);
  });
});
