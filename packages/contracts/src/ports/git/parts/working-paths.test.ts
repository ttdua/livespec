import { describe, expect, test } from "bun:test";
import { isWorkingPath } from "./working-paths.ts";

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
