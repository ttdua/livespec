import { describe, expect, test } from "bun:test";
import { createFixtureClock } from "../../../apps/web/src/lib/features/dev-fixture/server/fixture-clock.ts";

function fakeBase(start: number) {
  let t = start;
  return {
    base: () => t,
    set(next: number) {
      t = next;
    },
  };
}

describe("fixture clock", () => {
  test("advance moves now() by the given milliseconds from the base time", () => {
    const fake = fakeBase(1_000);
    const clock = createFixtureClock(fake.base);
    clock.advance(2);
    expect(clock.now().getTime()).toBe(1_002);
  });

  test("advances accumulate", () => {
    const fake = fakeBase(1_000);
    const clock = createFixtureClock(fake.base);
    clock.advance(1_000);
    clock.advance(1_000);
    expect(clock.now().getTime()).toBe(3_000);
  });

  test("reset sets the offset back to 0", () => {
    const fake = fakeBase(1_000);
    const clock = createFixtureClock(fake.base);
    clock.advance(5_000);
    clock.reset();
    expect(clock.now().getTime()).toBe(1_000);
  });

  test("returned dates are independent", () => {
    const fake = fakeBase(1_000);
    const clock = createFixtureClock(fake.base);
    const a = clock.now();
    a.setTime(0);
    expect(clock.now().getTime()).toBe(1_000);
  });
});
