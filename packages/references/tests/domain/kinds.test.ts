import { describe, expect, test } from "bun:test";
import { KIND_PREFIXES, REFERENCE_KINDS, kindOf } from "../../src/domain/kinds.ts";

describe("kindOf", () => {
  test("accepts prefixes and names case-insensitively", () => {
    expect(kindOf("req")).toBe("requirement");
    expect(kindOf("Requirement")).toBe("requirement");
  });
  test("unknown and partial names are undefined", () => {
    expect(kindOf("widget")).toBeUndefined();
    expect(kindOf("requ")).toBeUndefined();
  });
  test("every kind maps from its name and prefix", () => {
    for (const kind of REFERENCE_KINDS) {
      expect(kindOf(kind)).toBe(kind);
      expect(kindOf(KIND_PREFIXES[kind])).toBe(kind);
    }
  });
  test("prefixes are unique", () => {
    const prefixes = Object.values(KIND_PREFIXES);
    expect(new Set(prefixes).size).toBe(prefixes.length);
  });
});
