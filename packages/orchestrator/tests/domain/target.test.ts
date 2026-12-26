import { describe, expect, test } from "bun:test";
import { parseTarget } from "../../src/domain/target.ts";

describe("parseTarget", () => {
  test("change and Shaping references", () => {
    expect(parseTarget("ref:change/c1@5")).toEqual({ kind: "change", id: "c1" });
    expect(parseTarget("ref:shaping/sh%201@1")).toBeUndefined();
    expect(parseTarget("ref:shaping/sh1@1")).toEqual({ kind: "shaping", id: "sh1" });
  });
  test("anything else is refused", () => {
    for (const text of [
      "chg:c1",
      "c1",
      "ref:unit/u1@1",
      "ref:change/c1",
      "ref:change/%E0@1",
      "",
      "ref:change/c1@9007199254740993",
      "ref:change/c1@0",
      "ref:requirement/r1@1",
    ]) {
      expect(parseTarget(text)).toBeUndefined();
    }
  });
});
