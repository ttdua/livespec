import { describe, expect, test } from "bun:test";
import { isLeftClosed, plainFolders } from "../../src/build-folders/rules.ts";

describe("plainFolders", () => {
  test("names the plain folders of a .gitignore in file order", () => {
    const gitignore =
      "target/\n/dist\nbuild\nnotes\n*.log/\n!keep/\n# x/\nout/gen/\n a b/\n\\#odd/\n../up/\n";

    expect(plainFolders(gitignore)).toEqual(["target", "dist", "build", "out/gen", " a b"]);
  });

  test("reads CRLF lines, a byte order mark and trailing spaces as git does", () => {
    expect(plainFolders("\uFEFFtarget/  \r\ncoverage\r\n")).toEqual(["target", "coverage"]);
  });

  test("leaves out patterns that are no path below the folder", () => {
    expect(plainFolders("/\n./x/\na//b/\nsub/build\nq?/\n[ab]/\n\n")).toEqual([]);
  });
});

describe("isLeftClosed", () => {
  test.each([
    "node_modules",
    "a/node_modules/.cache",
    ".venv",
    "venv",
    "vendor/x",
    ".husky/_",
    ".claude",
    ".agents/skills",
    ".worktrees",
    ".idea",
    "Vendor",
    ".Husky",
  ])("keeps %s closed", (folder) => {
    expect(isLeftClosed(folder)).toBe(true);
  });

  test.each(["target", "apps/web/.svelte-kit", ".next", "-x", "dist é"])(
    "leaves %s to the other checks",
    (folder) => {
      expect(isLeftClosed(folder)).toBe(false);
    },
  );
});
