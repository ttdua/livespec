import { describe, expect, test } from "bun:test";
import { isAgentText, parseReport } from "../../src/domain/report.ts";

const report = { notes: "done", discoveries: ["a"], testsRun: [] };
const pathsOf = (raw: unknown) => {
  const parsed = parseReport(raw);
  return parsed.ok ? [] : parsed.error.paths;
};

describe("parseReport", () => {
  test("keeps the three fields only", () => {
    expect(parseReport({ ...report, extra: 1 })).toEqual({ ok: true, value: report });
  });
  test("accepts the limits", () => {
    const max = {
      notes: "n".repeat(4000),
      discoveries: Array.from({ length: 20 }, () => "d".repeat(1000)),
      testsRun: ["t"],
    };
    expect(pathsOf(max)).toEqual([]);
  });
  test.each([
    ["empty notes", { ...report, notes: "" }, ["notes"]],
    ["long notes", { ...report, notes: "n".repeat(4001) }, ["notes"]],
    ["an empty discovery", { ...report, discoveries: ["a", ""] }, ["discoveries.1"]],
    ["a long test", { ...report, testsRun: ["t".repeat(1001)] }, ["testsRun.0"]],
    ["a number as a test", { ...report, testsRun: [1] }, ["testsRun.0"]],
    ["21 discoveries", { ...report, discoveries: Array(21).fill("d") }, ["discoveries"]],
    ["no lists", { notes: "x" }, ["discoveries", "testsRun"]],
    ["no object", "report", ["notes", "discoveries", "testsRun"]],
  ])("refuses %s", (_name, raw, paths) => {
    expect(pathsOf(raw)).toEqual(paths);
  });
});

describe("isAgentText", () => {
  test("1 to 4000 characters", () => {
    expect([isAgentText("q"), isAgentText("q".repeat(4000))]).toEqual([true, true]);
    expect([isAgentText(""), isAgentText("q".repeat(4001)), isAgentText(1)]).toEqual([
      false,
      false,
      false,
    ]);
  });
});
