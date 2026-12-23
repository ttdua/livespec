import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { isIssueLinkPayload, linkDiff } from "../../src/domain/issue-links.ts";
import type { Routing } from "../../src/domain/values.ts";

const C1 = idOf("change", "c-1");
const C2 = idOf("change", "c-2");
const attach = (changeId: typeof C1, issues: readonly number[]): Routing => ({
  decision: "attach",
  changeId,
  issues,
});

describe("linkDiff", () => {
  test("a new attach adds one link per named issue", () => {
    expect(linkDiff(undefined, attach(C1, [12, 9]), false)).toEqual({
      removed: [],
      added: [
        { changeId: C1, issue: 12 },
        { changeId: C1, issue: 9 },
      ],
    });
  });
  test("another change moves the links", () => {
    expect(linkDiff(attach(C1, [12, 9]), attach(C2, [12]), false)).toEqual({
      removed: [
        { changeId: C1, issue: 12 },
        { changeId: C1, issue: 9 },
      ],
      added: [{ changeId: C2, issue: 12 }],
    });
  });
  test("the same change and issues change nothing", () => {
    expect(linkDiff(attach(C1, [12]), attach(C1, [12]), false)).toEqual({
      removed: [],
      added: [],
    });
  });
  test("other issues on the same change are swapped", () => {
    expect(linkDiff(attach(C1, [12]), attach(C1, [9]), false)).toEqual({
      removed: [{ changeId: C1, issue: 12 }],
      added: [{ changeId: C1, issue: 9 }],
    });
  });
  test("keeping the links removes none", () => {
    expect(linkDiff(attach(C1, [12]), attach(C2, [12]), true)).toEqual({
      removed: [],
      added: [{ changeId: C2, issue: 12 }],
    });
  });
  test("other decisions link nothing", () => {
    expect(linkDiff(undefined, { decision: "reply", issues: [12] }, false)).toEqual({
      removed: [],
      added: [],
    });
  });
});

describe("isIssueLinkPayload", () => {
  test("accepts a project, a change and an issue number", () => {
    expect(isIssueLinkPayload({ projectId: "p-1", changeId: "c-1", issue: 12 })).toBe(true);
  });
  test("refuses a missing or malformed field", () => {
    const good = { projectId: "p-1", changeId: "c-1", issue: 12 };
    for (const bad of [
      null,
      "x",
      { ...good, projectId: undefined },
      { ...good, changeId: "" },
      { ...good, issue: 0 },
      { ...good, issue: "12" },
    ]) {
      expect(isIssueLinkPayload(bad)).toBe(false);
    }
  });
});
