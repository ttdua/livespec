import { describe, expect, test } from "bun:test";
import { hasAsciiControl, isRecord } from "../../src/kernel/guards.ts";

describe("isRecord", () => {
  test("accepts plain objects only", () => {
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord(null)).toBe(false);
    expect(isRecord([1])).toBe(false);
    expect(isRecord("x")).toBe(false);
  });
});

describe("hasAsciiControl", () => {
  test("finds C0 controls and DEL anywhere in the text", () => {
    for (const text of ["\u0000", "a\u001fb", "a\u007f", "\tx", "x\n"]) {
      expect(hasAsciiControl(text)).toBe(true);
    }
  });

  test("accepts printable text, including non-ASCII controls", () => {
    for (const text of ["", "main", "feature/x", "a b", "\u0080", "é", "\u2028"]) {
      expect(hasAsciiControl(text)).toBe(false);
    }
  });
});
