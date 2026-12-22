import { describe, expect, test } from "bun:test";
import { tooLong, unsafePath } from "../../src/domain/limits.ts";

describe("limits", () => {
  test("tooLong reports an issue only past the maximum", () => {
    expect(tooLong("title", "a".repeat(5), 5)).toEqual([]);
    expect(tooLong("title", "a".repeat(6), 5)).toEqual([
      { path: "title", message: "title must be at most 5 characters" },
    ]);
    expect(tooLong("title", 7, 5)).toEqual([]);
  });

  test("unsafePath refuses backslash, NUL, empty segment and long paths", () => {
    expect(unsafePath("src/a.ts")).toBeUndefined();
    expect(unsafePath("src\\a.ts")).toBeDefined();
    expect(unsafePath("src//a.ts")).toBeDefined();
    expect(unsafePath("src/\0a.ts")).toBeDefined();
    expect(unsafePath("a".repeat(1_001))).toBeDefined();
    expect(unsafePath("a".repeat(1_000))).toBeUndefined();
  });
});
