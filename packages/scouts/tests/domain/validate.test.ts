import { describe, expect, test } from "bun:test";
import { checkFinding, checkResult } from "../../src/domain/validate.ts";

const finding = (patch: Record<string, unknown> = {}) => ({
  text: "rateLimit is called twice",
  files: [{ path: "src/a.ts", line: 3 }],
  evidence: [{ kind: "file", path: "src/a.ts", line: 3 }],
  ...patch,
});

describe("scout finding issues", () => {
  test("a valid finding has none", () => {
    expect(checkFinding(finding())).toEqual([]);
  });

  test("Finding issues are named", () => {
    const issues = checkFinding(finding({ text: " ", files: [{ path: "a.ts", line: 0 }] }));
    expect(issues.map((i) => i.path)).toEqual(["text", "files.0.line"]);
  });

  test("text of 2001 characters is an issue at text", () => {
    expect(checkFinding(finding({ text: "x".repeat(2001) })).map((i) => i.path)).toEqual(["text"]);
    expect(checkFinding(finding({ text: "x".repeat(2000) }))).toEqual([]);
  });

  test("empty files and evidence, and a non-object are issues", () => {
    expect(checkFinding(finding({ files: [], evidence: [] })).map((i) => i.path)).toEqual([
      "files",
      "evidence",
    ]);
    expect(checkFinding("x").map((i) => i.path)).toEqual([""]);
  });

  test("evidence variants are checked field by field", () => {
    const issues = checkFinding(
      finding({
        evidence: [
          { kind: "command", command: "", output: "ok" },
          { kind: "link", url: " " },
          { kind: "file", path: "a", line: 1.5 },
          { kind: "other" },
        ],
      }),
    );
    expect(issues.map((i) => i.path)).toEqual([
      "evidence.0.command",
      "evidence.1.url",
      "evidence.2.line",
      "evidence.3.kind",
    ]);
  });

  test("more than 20 files is an issue", () => {
    const files = Array.from({ length: 21 }, () => ({ path: "a.ts" }));
    expect(checkFinding(finding({ files })).map((i) => i.path)).toEqual(["files"]);
  });
});

describe("scout result issues", () => {
  test("a blank summary is an issue at summary", () => {
    const r = checkResult({ summary: "   ", openPoints: [] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.issues.map((i) => i.path)).toEqual(["summary"]);
  });

  test("a blank open point is an issue at openPoints.0", () => {
    const r = checkResult({ summary: "s", openPoints: [" "] });
    if (r.ok) throw new Error("expected issues");
    expect(r.error.issues.map((i) => i.path)).toEqual(["openPoints.0"]);
  });

  test("a valid result is returned as given", () => {
    expect(checkResult({ summary: "s", openPoints: ["a"] })).toEqual({
      ok: true,
      value: { summary: "s", openPoints: ["a"] },
    });
  });

  test("lengths and counts are checked", () => {
    const r = checkResult({ summary: "x".repeat(4001), openPoints: Array(21).fill("a") });
    if (r.ok) throw new Error("expected issues");
    expect(r.error.issues.map((i) => i.path)).toEqual(["summary", "openPoints"]);
  });
});

describe("scout result open points", () => {
  test("an open point spanning lines is an issue", () => {
    for (const p of ["a\nb", "a\rb"]) {
      const r = checkResult({ summary: "s", openPoints: ["ok", p] });
      expect(r).toEqual({
        ok: false,
        error: { issues: [{ path: "openPoints.1", message: "must be one line" }] },
      });
    }
  });
});
