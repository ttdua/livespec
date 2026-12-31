import { describe, expect, test } from "bun:test";
import { editIssues } from "../../../apps/web/src/lib/features/shaping-review/domain/edit-issues.ts";
import { brief, own } from "./briefs.ts";

const issues = (first: object, second: object = {}) =>
  Object.fromEntries(
    editIssues(brief, [
      { ...own[0]!, ...first },
      { ...own[1]!, ...second },
    ]),
  );

describe("edit issues", () => {
  test("the brief's own values have none", () => {
    expect(issues({})).toEqual({});
  });

  test("Invalid name", () => {
    expect(issues({ base: "Rate Limit" })).toEqual({
      0: { name: "Use lower-case letters, digits and single hyphens." },
    });
    expect(issues({ base: "a".repeat(42) })).toEqual({
      0: { name: "The name must be at most 41 characters." },
    });
  });

  test("a repeated name is said at every change that has it", () => {
    const repeated = { name: "Another change of this brief has this name." };
    expect(issues({ base: "per-ip-cap" })).toEqual({ 0: repeated, 1: repeated });
  });

  test("Dependency cycle", () => {
    const cycle = { dependsOn: "These changes depend on each other." };
    expect(issues({ dependsOn: [{ proposed: 1 }] })).toEqual({ 0: cycle, 1: cycle });
  });

  test("a bad name and a cycle are both said", () => {
    expect(issues({ base: "No", dependsOn: [{ proposed: 1 }] })[0]).toEqual({
      name: "Use lower-case letters, digits and single hyphens.",
      dependsOn: "These changes depend on each other.",
    });
  });
});
