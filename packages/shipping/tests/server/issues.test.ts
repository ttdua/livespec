import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { CAP, OTHER, REPO, codeOf, must, setupShipping, type Harness } from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupShipping();
  h.addChange(OTHER, "c", "Change C", "o1");
});
afterEach(() => h.dispose());

const issuesOf = async () => must(await h.service.issuesOf(CAP));

describe("issues a merge will close", () => {
  test("Issues listed for the Ship gate", async () => {
    await h.addIssue(12);
    await h.addIssue(20);
    h.issueLinks.links.set(CAP, [20, 12]);
    h.issueLinks.links.set(OTHER, [20]);
    expect(await issuesOf()).toEqual({
      issues: [
        { number: 12, closes: true, keptOpenBy: [] },
        { number: 20, closes: false, keptOpenBy: ["c"] },
      ],
      complete: true,
    });
  });

  test("a label of another open change keeps the issue open", async () => {
    await h.addIssue(12, ["livespec:c"]);
    h.issueLinks.links.set(CAP, [12]);
    expect((await issuesOf()).issues).toEqual([{ number: 12, closes: false, keptOpenBy: ["c"] }]);
  });

  test("closed and unknown issues are not listed", async () => {
    await h.addIssue(12);
    must(await h.forge.closeIssue(REPO, 12));
    h.issueLinks.links.set(CAP, [12, 99]);
    expect(await issuesOf()).toEqual({ issues: [], complete: true });
  });

  test("issues with the label are read for a change made by a Shaping only", async () => {
    await h.addIssue(12, ["livespec:per-ip-cap"]);
    await h.addIssue(13, ["livespec:per-ip-cap"]);
    h.issueLinks.links.set(CAP, [13]);
    expect((await issuesOf()).issues.map((i) => i.number)).toEqual([13]);
    expect(h.shipForge.count("listOpenIssues")).toBe(0);
    h.changes.update(CAP, { fromShaping: true });
    expect((await issuesOf()).issues.map((i) => i.number)).toEqual([12, 13]);
  });

  test("a change without links or a Shaping makes no forge call", async () => {
    h.shipForge.failure = "unavailable";
    expect(await issuesOf()).toEqual({ issues: [], complete: true });
  });

  test.each(["getIssue", "listOpenIssues", "project"] as const)(
    "Forge unreachable (%s)",
    async (what) => {
      await h.addIssue(12, ["livespec:c"]);
      await h.addIssue(20);
      h.changes.update(CAP, { fromShaping: true });
      h.issueLinks.links.set(CAP, [20, 12]);
      h.issueLinks.links.set(OTHER, [20]);
      if (what === "project") h.shipForge.failure = "unavailable";
      else h.forge.failNext(what, "unavailable");
      expect(await issuesOf()).toEqual({
        issues: [
          { number: 12, closes: true, keptOpenBy: [] },
          { number: 20, closes: false, keptOpenBy: ["c"] },
        ],
        complete: false,
      });
    },
  );

  test.each(["before the issues are listed", "between the list and an issue"])(
    "a lost access %s answers the stored issues",
    async (when) => {
      await h.addIssue(12);
      h.changes.update(CAP, { fromShaping: true });
      h.issueLinks.links.set(CAP, [12]);
      if (when === "before the issues are listed") h.shipForge.isHidden = true;
      h.shipForge.intercept("getIssue", async (run) => {
        h.shipForge.isHidden = true;
        return run();
      });
      expect(await issuesOf()).toEqual({
        issues: [{ number: 12, closes: true, keptOpenBy: [] }],
        complete: false,
      });
    },
  );

  test("a repository without issues lists the linked ones as complete", async () => {
    await h.addIssue(12);
    h.changes.update(CAP, { fromShaping: true });
    h.issueLinks.links.set(CAP, [12]);
    h.forge.failNext("listOpenIssues", "not-found");
    h.forge.failNext("listOpenIssues", "not-found");
    expect(await issuesOf()).toEqual({
      issues: [{ number: 12, closes: true, keptOpenBy: [] }],
      complete: true,
    });
  });

  test("a failed second read of the issue list is a failed read", async () => {
    await h.addIssue(12);
    h.changes.update(CAP, { fromShaping: true });
    h.issueLinks.links.set(CAP, [12]);
    h.forge.failNext("listOpenIssues", "not-found");
    h.forge.failNext("listOpenIssues", "unavailable");
    expect((await issuesOf()).complete).toBe(false);
  });

  test("an unknown change is refused, in its span", async () => {
    const id = idOf("change", "chg-none");
    expect(codeOf(await h.service.issuesOf(id))).toBe("change-not-found");
    expect(h.tracer.spans.at(-1)).toEqual({
      name: "shipping.issuesOf",
      attributes: { "change.id": id, "error.code": "change-not-found" },
    });
  });
});
