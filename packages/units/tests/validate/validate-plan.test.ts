import { describe, expect, test } from "bun:test";
import { rawUnit } from "../testing/builders.ts";
import { parsePlannedUnits } from "../../src/validate/validate-plan.ts";

const issuesOf = (raw: unknown): string[] => {
  const r = parsePlannedUnits(raw);
  return r.ok ? [] : r.error.map((i) => i.path);
};

describe("parsePlannedUnits", () => {
  test("parses a unit with optional classification", () => {
    const r = parsePlannedUnits([rawUnit("form", { tags: ["backend"], buildMode: "inline" })]);
    expect(r.ok && r.value[0]?.name).toBe("form");
    expect(r.ok && r.value[0]?.buildMode).toBe("inline");
  });

  test("tags and build mode are optional", () => {
    const r = parsePlannedUnits([rawUnit("form")]);
    expect(r.ok && r.value[0]?.buildMode).toBeUndefined();
  });

  test("a non-list plan is refused", () => {
    expect(issuesOf({})).toEqual([""]);
  });

  test("shape issues carry the path of the field", () => {
    expect(
      issuesOf([
        rawUnit("a"),
        rawUnit("b", { difficulty: "huge", verify: 3, files: "x", buildMode: "x" }),
      ]).toSorted(),
    ).toEqual(["1.buildMode", "1.difficulty", "1.files", "1.verify"]);
  });

  test("a missing field is listed", () => {
    const { verify: _verify, ...rest } = rawUnit("a");
    expect(issuesOf([rest])).toEqual(["0.verify"]);
  });
});
