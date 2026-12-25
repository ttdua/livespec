import { describe, expect, test } from "bun:test";
import { lineDiff } from "../../src/domain/line-diff.ts";

const shown = (oldText: string | undefined, newText: string) =>
  lineDiff(oldText, newText).map((l) => `${l.kind} ${l.text}`);

/** Every list of at most `length` of the lines. */
function textsUpTo(length: number, lines: readonly string[]): readonly (readonly string[])[] {
  if (length === 0) return [[]];
  const shorter = textsUpTo(length - 1, lines);
  const longest = shorter.filter((text) => text.length === length - 1);
  return [...shorter, ...longest.flatMap((text) => lines.map((line) => [...text, line]))];
}

/** The length of the longest common subsequence, by its definition. */
function common(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  if (a[0] === b[0]) return 1 + common(a.slice(1), b.slice(1));
  return Math.max(common(a.slice(1), b), common(a, b.slice(1)));
}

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

  test("unchanged lines between two hunks are same", () => {
    expect(shown("a\nb\nc\nd\ne", "a\nB\nc\nd\nE\nf")).toEqual([
      "same a",
      "removed b",
      "added B",
      "same c",
      "same d",
      "removed e",
      "added E",
      "added f",
    ]);
  });

  test("a moved line is removed once and added once", () => {
    expect(shown("a\nb\nc", "b\nc\na")).toEqual(["removed a", "same b", "same c", "added a"]);
  });

  test("every short edit has the fewest changed lines, in order, removed before added", () => {
    const texts = textsUpTo(4, ["a", "b", "c"]);
    for (const before of texts) {
      for (const after of texts) {
        const lines = lineDiff(before.join("\n"), after.join("\n"));
        const side = (left: "removed" | "added") =>
          lines.filter((l) => l.kind === "same" || l.kind === left).map((l) => l.text);
        const same = lines.filter((l) => l.kind === "same").length;
        const kinds = lines.map((l) => l.kind).join(" ");
        expect({ before: side("removed"), after: side("added"), same }).toEqual({
          before: [...before],
          after: [...after],
          same: common(before, after),
        });
        expect(kinds).not.toContain("added removed");
      }
    }
  });

  test("a few edits far apart in a large file are told apart", () => {
    const before = Array.from({ length: 50_000 }, (_, i) => `line ${i}`);
    const after = before.with(10, "first").with(25_000, "second").with(49_990, "third");
    const lines = lineDiff(before.join("\n"), after.join("\n"));
    const changed = lines.filter((l) => l.kind !== "same").map((l) => `${l.kind} ${l.text}`);
    expect(changed).toEqual([
      "removed line 10",
      "added first",
      "removed line 25000",
      "added second",
      "removed line 49990",
      "added third",
    ]);
  });

  test("an edit of 600 changed lines is within the bound", () => {
    const own = (side: string) => Array.from({ length: 150 }, (_, i) => `${side}${i}`);
    const text = (side: string) => [...own(side), "shared", ...own(side)].join("\n");
    const same = lineDiff(text("a"), text("b")).filter((l) => l.kind === "same");
    expect(same).toEqual([{ kind: "same", text: "shared" }]);
  });

  test("past the bound the middle is all removed, then all added", () => {
    const own = (side: string) => Array.from({ length: 2000 }, (_, i) => `${side}${i}`);
    const text = (side: string) =>
      ["head", ...own(side), "shared", ...own(side), "tail"].join("\n");
    const lines = lineDiff(text("a"), text("b"));
    expect(lines.filter((l) => l.kind === "same").map((l) => l.text)).toEqual(["head", "tail"]);
    expect(lines.findLastIndex((l) => l.kind === "removed")).toBe(4001);
    expect(lines.findIndex((l) => l.kind === "added")).toBe(4002);
  });
});
