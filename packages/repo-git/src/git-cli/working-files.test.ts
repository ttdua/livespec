import { describe, expect, test } from "bun:test";
import { isWorkingPrefix, parseLsFiles } from "./working-files.ts";

describe("parseLsFiles", () => {
  test("splits on NUL, drops empties and duplicates, sorts by code point", () => {
    expect(parseLsFiles("b.md\0a.md\0\0b.md\0B.md\0")).toEqual(["B.md", "a.md", "b.md"]);
  });

  test("empty output lists nothing", () => {
    expect(parseLsFiles("")).toEqual([]);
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
