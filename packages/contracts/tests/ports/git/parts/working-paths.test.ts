import { describe, expect, test } from "bun:test";
import {
  compareCodePoints,
  isWorkingPath,
  isWorkingPrefix,
} from "../../../../src/ports/git/parts/working-paths.ts";

describe("isWorkingPath", () => {
  test("accepts relative paths", () => {
    expect(isWorkingPath("specs/a.md")).toBe(true);
    expect(isWorkingPath("specs/b/c.md")).toBe(true);
  });

  test("rejects empty, absolute and escaping paths", () => {
    for (const path of [
      "",
      "/tmp/x.md",
      "../x.md",
      "specs/../x",
      "specs//a.md",
      "./specs/a.md",
      "specs/.",
    ]) {
      expect(isWorkingPath(path)).toBe(false);
    }
  });
});

describe("isWorkingPrefix", () => {
  test("needs a trailing slash and a working path", () => {
    expect(isWorkingPrefix("specs/")).toBe(true);
    expect(isWorkingPrefix("specs")).toBe(false);
    expect(isWorkingPrefix("/")).toBe(false);
    expect(isWorkingPrefix("../")).toBe(false);
  });
});

describe("compareCodePoints", () => {
  test("orders by code point", () => {
    expect(["b", "a", "B"].toSorted(compareCodePoints)).toEqual(["B", "a", "b"]);
  });
});
