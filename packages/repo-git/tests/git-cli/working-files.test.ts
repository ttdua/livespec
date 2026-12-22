import { describe, expect, test } from "bun:test";
import { parseLsFiles } from "../../src/git-cli/working-files.ts";

describe("parseLsFiles", () => {
  test("splits on NUL, drops empties and duplicates, sorts by code point", () => {
    expect(parseLsFiles("b.md\0a.md\0\0b.md\0B.md\0")).toEqual(["B.md", "a.md", "b.md"]);
  });

  test("empty output lists nothing", () => {
    expect(parseLsFiles("")).toEqual([]);
  });
});
