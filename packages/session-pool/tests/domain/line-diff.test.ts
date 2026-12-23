import { describe, expect, test } from "bun:test";
import { lineDiff } from "../../src/domain/line-diff.ts";

const shown = (oldText: string | undefined, newText: string) =>
  lineDiff(oldText, newText).map((l) => `${l.kind} ${l.text}`);

describe("lineDiff", () => {
  test("common ends are same, the middle is removed then added", () => {
    expect(shown("a\nb\nc", "a\nx\ny\nc")).toEqual([
      "same a",
      "removed b",
      "added x",
      "added y",
      "same c",
    ]);
  });

  test("without an old text every line is added", () => {
    expect(shown(undefined, "a\nb\n")).toEqual(["added a", "added b"]);
  });

  test("equal texts are all same", () => {
    expect(shown("a\na", "a\na")).toEqual(["same a", "same a"]);
  });

  test("a line shared by both ends is counted once", () => {
    expect(shown("a\na", "a\na\na")).toEqual(["same a", "same a", "added a"]);
  });

  test("an empty text has no lines", () => {
    expect(shown("", "a")).toEqual(["added a"]);
    expect(shown("a", "")).toEqual(["removed a"]);
  });
});
