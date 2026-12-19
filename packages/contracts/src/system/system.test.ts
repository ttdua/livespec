import { describe, expect, test } from "bun:test";
import { describeClockContract } from "../testing/clock.ts";
import { describeIdGeneratorContract } from "../testing/id-generator.ts";
import { systemClock } from "./clock.ts";
import { systemIdGenerator } from "./id-generator.ts";

describeClockContract("systemClock", () => ({ clock: systemClock }));
describeIdGeneratorContract("systemIdGenerator", () => ({ ids: systemIdGenerator }));

describe("systemIdGenerator order", () => {
  test("system ids follow creation order", () => {
    const kinds = ["change", "project", "session"] as const;
    let previous = "";
    for (let i = 0; i < 1000; i++) {
      const id: string = systemIdGenerator.next(kinds[i % kinds.length] ?? "change");
      expect(id > previous).toBe(true);
      previous = id;
    }
  });
});
