import { describe, expect, test } from "bun:test";
import { ok } from "@livespec/contracts";
import { KIND_PREFIXES, REFERENCE_KINDS, kindOf } from "../../src/domain/kinds.ts";
import { parseReference } from "../../src/domain/reference.ts";

describe("kindOf", () => {
  test("accepts prefixes and names case-insensitively", () => {
    expect(kindOf("req")).toBe("requirement");
    expect(kindOf("Requirement")).toBe("requirement");
  });
  test("Shaping kind", () => {
    expect<string | undefined>(kindOf("sh")).toBe("shaping");
    expect<string | undefined>(kindOf("shaping")).toBe("shaping");
    expect<unknown>(parseReference("ref:shaping/s-1@2")).toEqual(
      ok({ kind: "shaping", id: "s-1", version: 2 }),
    );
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
