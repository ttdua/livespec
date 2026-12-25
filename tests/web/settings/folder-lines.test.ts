import { expect, test } from "bun:test";
import {
  folderIssues,
  toFolders,
  toLines,
} from "../../../apps/web/src/lib/features/settings/domain/folder-lines.ts";

test("one path per line, trimmed, blank lines dropped", () => {
  expect(toFolders(" a \r\n\n b/c\n")).toEqual(["a", "b/c"]);
  expect(toFolders("  \n")).toEqual([]);
});

test("the text of a list is one path per line", () => {
  expect(toLines(["a", "b/c"])).toBe("a\nb/c");
});

test("an issue about an entry starts with the entry", () => {
  expect(
    folderIssues(["../x"], [{ path: "settings.writableFolders.0", message: "is unsafe" }]),
  ).toEqual([{ path: ["folders"], message: "../x: is unsafe" }]);
});

test("an issue about the list keeps its message", () => {
  expect(folderIssues(["a"], [{ path: "settings.writableFolders", message: "too many" }])).toEqual([
    { path: ["folders"], message: "too many" },
  ]);
});
