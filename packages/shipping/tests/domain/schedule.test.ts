import { describe, expect, test } from "bun:test";
import { nextReadAt, READ_FAST_MS, READ_SLOW_MS } from "../../src/domain/schedule.ts";

describe("nextReadAt", () => {
  const now = new Date(1_000);

  test("reads again after 30 seconds while the checks are pending", () => {
    expect(READ_FAST_MS).toBe(30_000);
    expect(nextReadAt("checks-pending", now)).toEqual(new Date(31_000));
  });

  test.each(["ready", "checks-failed", "no-checks"] as const)(
    "reads again after 5 minutes when the answer is %s",
    (verdict) => {
      expect(READ_SLOW_MS).toBe(300_000);
      expect(nextReadAt(verdict, now)).toEqual(new Date(301_000));
    },
  );
});
