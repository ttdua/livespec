import { describe, expect, test } from "bun:test";
import { pathInAny, toolDetail, toolSummary } from "../../src/domain/tool-detail.ts";

const diff = (path: string, newText = "two", oldText = "one") => ({ path, oldText, newText });

describe("toolDetail", () => {
  test("a path inside the working directory becomes relative", () => {
    const detail = toolDetail({ diffs: [diff("/w/src/a.ts"), diff("/other/a.ts")] }, "/w");
    expect(detail?.diffs.map((d) => d.path)).toEqual(["src/a.ts", "/other/a.ts"]);
  });

  test("a sibling of the working directory and a path leaving it stay absolute", () => {
    const paths = ["/w2/a.ts", "/w/../etc/a.ts"];
    const detail = toolDetail({ diffs: paths.map((p) => diff(p)) }, "/w");
    expect(detail?.diffs.map((d) => d.path)).toEqual(paths);
  });

  test("the working directory itself and paths that are not plainly inside stay as they are", () => {
    const paths = ["/w", "/w/", "/w//etc/a.ts", "/w/src/../../x", "src/a.ts"];
    const detail = toolDetail({ diffs: paths.map((p) => diff(p)) }, "/w");
    expect(detail?.diffs.map((d) => d.path)).toEqual(paths);
  });

  test("a working directory with a trailing slash works", () => {
    const detail = toolDetail({ diffs: [diff("/w/src/a..b.ts"), diff("/w2/a.ts")] }, "/w/");
    expect(detail?.diffs.map((d) => d.path)).toEqual(["src/a..b.ts", "/w2/a.ts"]);
  });

  test("output keeps its last 8192 bytes", () => {
    const output = "a".repeat(11_808) + "b".repeat(8192);
    expect(toolDetail({ output }, "/w")).toStrictEqual({
      diffs: [],
      omittedDiffs: 0,
      output: { text: "b".repeat(8192), cut: true },
    });
  });

  test("short content is kept whole and not marked", () => {
    expect(toolDetail({ diffs: [diff("/w/a")], output: "ok" }, "/w")).toStrictEqual({
      diffs: [{ path: "a", oldText: "one", newText: "two", cut: false }],
      omittedDiffs: 0,
      output: { text: "ok", cut: false },
    });
  });

  test("keeps the first 20 diffs and the beginning of each side", () => {
    const diffs = Array.from({ length: 25 }, (_, i) => diff(`/w/${i}`));
    diffs[0] = diff("/w/0", "x".repeat(8192) + "y".repeat(808), "o".repeat(9000));
    const detail = toolDetail({ diffs }, "/w");
    expect(detail?.diffs).toHaveLength(20);
    expect(detail?.omittedDiffs).toBe(5);
    expect(detail?.diffs[0]).toStrictEqual({
      path: "0",
      oldText: "o".repeat(8192),
      newText: "x".repeat(8192),
      cut: true,
    });
    expect(detail?.diffs[1]?.cut).toBe(false);
  });

  test("a cut never splits a UTF-8 character", () => {
    // "é" is two bytes, so an odd offset puts the limit inside a character on both sides.
    const text = `a${"é".repeat(5000)}`;
    const detail = toolDetail(
      { diffs: [{ path: "a", newText: text }], output: `${"é".repeat(5000)}a` },
      "/w",
    );
    expect(detail?.diffs[0]?.newText).toBe(`a${"é".repeat(4095)}`);
    expect(detail?.output?.text).toBe(`${"é".repeat(4095)}a`);
  });

  test("a call with neither diffs nor output has no detail", () => {
    expect(toolDetail({}, "/w")).toBeUndefined();
    expect(toolDetail({ diffs: [], output: "" }, "/w")).toBeUndefined();
    expect(toolSummary({}, "/w")).toBeUndefined();
  });
});

describe("pathInAny", () => {
  test("a path is relative to the innermost form of the working directory it is in", () => {
    const paths = ["/w/a.ts", "/w/link/a.ts", "/w/link/../b.ts", "/other/a.ts"];
    const shown = ["a.ts", "a.ts", "/w/link/../b.ts", "/other/a.ts"];
    expect(paths.map((p) => pathInAny(["/w/link", "/w"], p))).toEqual(shown);
    expect(paths.map((p) => pathInAny(["/w", "/w/link"], p))).toEqual(shown);
  });
});

describe("toolSummary", () => {
  test("counts lines and bytes of the uncut text", () => {
    const newText = "n\n".repeat(9000);
    const diffs = [{ path: "/w/new.ts", newText }, diff("/w/a.ts", "a\nx\ny\nc", "a\nb\nc")];
    expect(toolSummary({ diffs, output: "o".repeat(20_000) }, "/w")).toStrictEqual({
      files: [
        { path: "new.ts", added: 9000, removed: 0 },
        { path: "a.ts", added: 2, removed: 1 },
      ],
      omittedDiffs: 0,
      outputBytes: 20_000,
      cut: true,
    });
  });

  test("an edit with two hunks counts only the lines that changed", () => {
    const diffs = [diff("/w/a.ts", "x\nb\nc\ny\nz", "a\nb\nc\nd")];
    expect(toolSummary({ diffs }, "/w")?.files).toEqual([{ path: "a.ts", added: 3, removed: 2 }]);
  });

  test("lists the kept diffs only and says how many were left out", () => {
    const diffs = Array.from({ length: 25 }, (_, i) => diff(`/w/${i}`));
    const summary = toolSummary({ diffs }, "/w");
    expect(summary?.files).toHaveLength(20);
    expect([summary?.omittedDiffs, summary?.outputBytes, summary?.cut]).toEqual([5, 0, true]);
  });

  test("nothing left out is not marked as cut", () => {
    expect(toolSummary({ output: "é" }, "/w")).toStrictEqual({
      files: [],
      omittedDiffs: 0,
      outputBytes: 2,
      cut: false,
    });
  });
});
