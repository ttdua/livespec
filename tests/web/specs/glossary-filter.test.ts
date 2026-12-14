import { describe, expect, test } from "bun:test";
import { filterTerms } from "../../../apps/web/src/lib/features/specs/domain.ts";

const rows = [
  { id: "1", term: "Cap", definition: "An upper bound.", badges: [] },
  { id: "2", term: "Unit", definition: "One piece of work.", badges: [] },
];

describe("filterTerms", () => {
  test("matches term or definition, ignoring case", () => {
    expect(filterTerms(rows, "unit").map((r) => r.term)).toEqual(["Unit"]);
    expect(filterTerms(rows, "BOUND").map((r) => r.term)).toEqual(["Cap"]);
  });

  test("ignores surrounding whitespace", () => {
    expect(filterTerms(rows, " UNIT ").map((r) => r.term)).toEqual(["Unit"]);
  });

  test("no match gives none", () => {
    expect(filterTerms(rows, "zzz")).toEqual([]);
  });

  test("empty or whitespace shows all", () => {
    expect(filterTerms(rows, "")).toEqual([...rows]);
    expect(filterTerms(rows, "  ")).toEqual([...rows]);
  });
});
