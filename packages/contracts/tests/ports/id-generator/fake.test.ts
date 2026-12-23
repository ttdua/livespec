import { describe, expect, test } from "bun:test";
import { describeIdGeneratorContract } from "../../testing/id-generator.ts";
import { SequentialIdGenerator } from "./fake.ts";

describeIdGeneratorContract("SequentialIdGenerator", () => ({
  ids: new SequentialIdGenerator(),
}));

describe("SequentialIdGenerator", () => {
  test("sequential ids are predictable", () => {
    const ids = new SequentialIdGenerator();
    expect(String(ids.next("change"))).toBe("change-1");
    expect(String(ids.next("change"))).toBe("change-2");
    expect(String(ids.next("unit"))).toBe("unit-1");
  });
});
