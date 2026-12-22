import { describe, expect, test } from "bun:test";
import { describeClockContract } from "../testing/clock.ts";
import { describeIdGeneratorContract } from "../testing/id-generator.ts";
import { systemClock } from "../../src/system/clock.ts";
import { systemIdGenerator } from "../../src/system/id-generator.ts";
import { describeTimersContract } from "../testing/timers.ts";
import { systemTimers } from "../../src/system/timers.ts";

describeClockContract("systemClock", () => ({ clock: systemClock }));
describeIdGeneratorContract("systemIdGenerator", () => ({ ids: systemIdGenerator }));
describeTimersContract("systemTimers", () => ({
  timers: systemTimers,
  bringDue: () => new Promise((resolve) => setTimeout(resolve, 5)),
}));

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("systemIdGenerator order", () => {
  test("system ids follow creation order", () => {
    const kinds = Array.from({ length: 1000 }, (_, i) =>
      i % 3 === 0 ? ("change" as const) : i % 3 === 1 ? ("project" as const) : ("session" as const),
    );
    let previous = "";
    for (const kind of kinds) {
      const id: string = systemIdGenerator.next(kind);
      expect(id).toMatch(UUID_V7);
      expect(id > previous).toBe(true);
      previous = id;
    }
  });
});
