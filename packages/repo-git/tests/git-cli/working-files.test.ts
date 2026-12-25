import { describe, expect, test } from "bun:test";
import { parseNulPaths } from "../../src/git-cli/working-files.ts";

describe("parseNulPaths", () => {
  test("splits on NUL, drops empties and duplicates, sorts by code point", () => {
    expect(parseNulPaths("b.md\0a.md\0\0b.md\0B.md\0")).toEqual(["B.md", "a.md", "b.md"]);
  });

  test("empty output lists nothing", () => {
    expect(parseNulPaths("")).toEqual([]);
  });
});
