import { describe, expect, test } from "bun:test";
import { formatChip } from "@livespec/references";
import {
  diffLines,
  diffWords,
  type TextDiff,
} from "../../../apps/web/src/lib/features/references/domain.ts";

const joined = (diff: TextDiff, kind: "added" | "removed") =>
  diff
    .filter((part) => part.kind === "same" || part.kind === kind)
    .map((part) => part.text)
    .join("");

const PAIRS: readonly (readonly [string, string])[] = [
  ["Requests SHALL be capped.", "Requests per IP SHALL be capped."],
  ["one two three", "one three"],
  ["one\ntwo\nthree\n", "one\n2\nthree\n"],
  ["a client sends", "a client sends twice"],
  ["Giới hạn mỗi IP.", "Giới hạn mỗi địa chỉ IP."],
  ["Yêu cầu bị từ chối\nsau 100 lần.", "Yêu cầu được xếp hàng\nsau 200 lần."],
  ["  leading and trailing  ", "leading, and trailing"],
  ["x", "y"],
  ["\n\nparagraph\n", "paragraph\n\nsecond"],
  ["same words other order", "other order same words"],
];

describe("diffWords", () => {
  test("Changed words are marked", () => {
    expect(diffWords("Requests SHALL be capped.", "Requests per IP SHALL be capped.")).toEqual([
      { kind: "same", text: "Requests " },
      { kind: "added", text: "per IP " },
      { kind: "same", text: "SHALL be capped." },
    ]);
  });

  test("replaced words with a space between them are one removed and one added block", () => {
    expect(diffWords("keep old words now", "keep new terms now")).toEqual([
      { kind: "same", text: "keep " },
      { kind: "removed", text: "old words" },
      { kind: "added", text: "new terms" },
      { kind: "same", text: " now" },
    ]);
  });

  test("equal texts are one unchanged part", () => {
    expect(diffWords("It SHALL cap.", "It SHALL cap.")).toEqual([
      { kind: "same", text: "It SHALL cap." },
    ]);
  });

  test("an empty side is one added or one removed part", () => {
    expect(diffWords("", "new text")).toEqual([{ kind: "added", text: "new text" }]);
    expect(diffWords("old text", "")).toEqual([{ kind: "removed", text: "old text" }]);
    expect(diffWords("", "")).toEqual([]);
  });

  test("each side can be read back", () => {
    for (const [before, after] of PAIRS) {
      expect(joined(diffWords(before, after), "added"), after).toBe(after);
      expect(joined(diffWords(before, after), "removed"), before).toBe(before);
      expect(joined(diffLines(before, after), "added"), after).toBe(after);
      expect(joined(diffLines(before, after), "removed"), before).toBe(before);
    }
  });

  test("a chip whose version changed is removed and added whole", () => {
    const chip = (version: number) =>
      formatChip("Per-IP cap", { kind: "requirement", id: "doc_1", version });
    expect(diffWords(`See ${chip(1)} now`, `See ${chip(2)} now`)).toEqual([
      { kind: "same", text: "See " },
      { kind: "removed", text: chip(1) },
      { kind: "added", text: chip(2) },
      { kind: "same", text: " now" },
    ]);
  });

  test("Very long text", () => {
    const words = (prefix: string) =>
      Array.from({ length: 20_000 }, (_, i) => `${prefix}${i}`).join(" ");
    expect(diffWords(words("a"), words("b"))).toEqual([
      { kind: "removed", text: words("a") },
      { kind: "added", text: words("b") },
    ]);
  });
});

describe("diffLines", () => {
  test("whole lines are compared and a blank line between changes stays unchanged", () => {
    expect(diffLines("a\n\nb\nz\n", "c\n\nd\nz\n")).toEqual([
      { kind: "removed", text: "a\n" },
      { kind: "added", text: "c\n" },
      { kind: "same", text: "\n" },
      { kind: "removed", text: "b\n" },
      { kind: "added", text: "d\n" },
      { kind: "same", text: "z\n" },
    ]);
  });
});
