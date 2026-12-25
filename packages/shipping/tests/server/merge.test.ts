import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { domainError, err } from "@livespec/contracts";
import {
  CAP,
  GREEN,
  OTHER,
  REPO,
  codeOf,
  gateId,
  must,
  setupShipping,
  type Harness,
} from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupShipping();
  await h.approve(1);
  h.setChecks(GREEN);
});
afterEach(() => h.dispose());

const sent = () => h.shipForge.count("squashMerge");
const required = (state: "pending" | "failure") => [
  { name: "ci-ok", state, required: true } as const,
];

describe("merge command", () => {
  test("Merge refused while a required check is pending or failing", async () => {
    h.setChecks(required("pending"));
    expect(codeOf(await h.merge())).toBe("checks-pending");
    h.setChecks(required("failure"));
    expect(codeOf(await h.merge())).toBe("checks-failed");
    expect(sent()).toBe(0);
    expect((await h.shipment())?.stage).toBe("open");
  });

  test("Stored state is not trusted", async () => {
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ pull: { checks: GREEN } });
    h.setChecks(required("failure"));
    expect(codeOf(await h.merge())).toBe("checks-failed");
  });

  test("Only the user merges", async () => {
    expect(codeOf(await h.merge({ actor: "agent" }))).toBe("actor-not-allowed");
    expect(codeOf(await h.merge({ actor: "application" }))).toBe("actor-not-allowed");
  });

  test("Merge needs confirmation", async () => {
    expect(codeOf(await h.merge({ confirmed: false }))).toBe("confirmation-required");
  });

  test("No CI needs an acknowledgement", async () => {
    h.setChecks([]);
    h.clock.advance(300_000);
    expect(codeOf(await h.merge())).toBe("no-checks");
    expect(must(await h.merge({ withoutChecks: true })).stage).toBe("merged");
  });

  test("withoutChecks does not pass a pending or failed check", async () => {
    h.setChecks([]);
    expect(codeOf(await h.merge({ withoutChecks: true }))).toBe("checks-pending");
    h.setChecks(required("failure"));
    expect(codeOf(await h.merge({ withoutChecks: true }))).toBe("checks-failed");
  });

  test("Commit after the approval", async () => {
    h.git.commit(CAP, "c2");
    expect(codeOf(await h.merge())).toBe("head-moved");
    expect(sent()).toBe(0);
  });

  test("Commit pushed outside the application", async () => {
    h.git.commit(CAP, "c2");
    h.forge.setBranchHead(REPO, "livespec/per-ip-cap", "c2");
    h.setChecks(GREEN);
    expect(codeOf(await h.merge({ headSha: "c2" }))).toBe("head-moved");
    expect(sent()).toBe(0);
    await h.approve(2);
    h.setChecks(GREEN);
    expect(must(await h.merge({ headSha: "c2" })).stage).toBe("merged");
  });

  test("a shipment without an approved head is not merged", async () => {
    const stored = (await h.shipment())!;
    const { approvedHead: _head, ...without } = stored;
    await h.repo().save({ ...without, version: stored.version + 1 }, stored.version);
    expect(codeOf(await h.merge())).toBe("head-moved");
    expect(sent()).toBe(0);
  });

  test("a head other than the one the user saw is refused", async () => {
    expect(codeOf(await h.merge({ headSha: "c0" }))).toBe("head-moved");
  });

  test("Pull request retargeted on the forge", async () => {
    h.forge.retarget(REPO, 1, "release");
    expect(codeOf(await h.merge())).toBe("base-changed");
    expect(sent()).toBe(0);
  });

  test("Unmet exit condition", async () => {
    const issues = [
      { code: "dependency-not-merged", message: "waits", subject: "chg-other" },
      { code: "spec-conflict", message: "conflict", subject: "Per-IP cap" },
    ];
    h.changes.issues.set(CAP, issues);
    const r = await h.merge();
    expect(r).toMatchObject({
      ok: false,
      error: { code: "phase-incomplete", details: { issues } },
    });
  });

  test("an unknown change, an unshipped change and an abandoned one are refused", async () => {
    expect(codeOf(await h.merge({ changeId: OTHER }))).toBe("change-not-found");
    h.addChange(OTHER, "other", "Other", "o1");
    expect(codeOf(await h.merge({ changeId: OTHER }))).toBe("not-published");
    await h.abandon();
    expect(codeOf(await h.merge())).toBe("not-published");
  });

  test("a failed publish is not published", async () => {
    h.git.commit(CAP, "c2");
    h.git.failNext("exportAndPush", "push-rejected");
    await h.approve(2);
    expect(codeOf(await h.merge())).toBe("not-published");
  });

  test.each([
    ["clean", "workspace-failed"],
    ["head", "workspace-failed"],
    ["hasOtherCommits", "workspace-failed"],
  ] as const)("a failed read of %s is %s", async (op, code) => {
    h.git.failNext(op, "not-found");
    expect(codeOf(await h.merge())).toBe(code);
  });

  test.each(["getPullRequest", "getChecks"] as const)("a failed %s is refused", async (op) => {
    h.forge.failNext(op, "unavailable");
    expect(codeOf(await h.merge())).toBe("forge-unavailable");
    expect((await h.shipment())?.stage).toBe("open");
  });

  test("a merge whose head cannot be checked in the clone is no forge failure", async () => {
    h.forge.mergeOnForge(REPO, 1);
    h.git.failNext("holdsWork", "unauthorized");
    expect(await h.merge()).toMatchObject({
      ok: false,
      error: {
        code: "workspace-failed",
        message: "the merge could not be checked in the main clone",
        details: { code: "unauthorized" },
      },
    });
    expect((await h.shipment())?.stage).toBe("open");
  });

  test("a lost answer whose merge cannot be checked in the clone is no forge failure", async () => {
    h.shipForge.intercept("squashMerge", async (run) => {
      await run();
      return err(domainError("unavailable", "timeout"));
    });
    h.git.failNext("holdsWork", "failed");
    expect(await h.merge()).toMatchObject({
      ok: false,
      error: {
        code: "workspace-failed",
        message: "the merge could not be checked in the main clone",
        details: { code: "failed" },
      },
    });
    expect((await h.shipment())?.stage).toBe("merging");
  });

  test("a pull request deleted on the forge is closed", async () => {
    await h.shipForge.deletePull(1);
    expect(codeOf(await h.merge())).toBe("pull-request-closed");
    expect(sent()).toBe(0);
  });

  test("a repository that is no longer visible refuses the merge as unavailable", async () => {
    h.shipForge.isHidden = true;
    expect(await h.merge()).toMatchObject({
      ok: false,
      error: { code: "forge-unavailable", details: { code: "not-found" } },
    });
    expect((await h.shipment())?.pull?.state).toBe("open");
  });

  test("exit conditions that cannot be read block the merge", async () => {
    h.changes.issuesFailure = "pack-not-installed";
    expect(await h.merge()).toMatchObject({
      ok: false,
      error: { code: "phase-incomplete", details: { issues: [{ code: "pack-not-installed" }] } },
    });
  });

  test("a pull request found merged on the forge lands", async () => {
    h.forge.mergeOnForge(REPO, 1);
    expect(must(await h.merge()).stage).toBe("merged");
    expect(sent()).toBe(0);
  });

  test("the refusals come in the specified order", async () => {
    h.changes.issues.set(CAP, [{ code: "spec-conflict", message: "m" }]);
    h.git.setClean(CAP, false);
    h.git.commit(CAP, "c2");
    h.setChecks(required("failure"));
    h.forge.retarget(REPO, 1, "release");
    await h.returnTo("build");
    let closed = true;
    const read = async () => {
      const pr = await h.pullRequest();
      return { ok: true, value: closed ? { ...pr, state: "closed" } : pr };
    };
    const attempt = async (patch: Parameters<typeof h.merge>[0] = {}) => {
      h.shipForge.intercept("getPullRequest", read);
      const code = codeOf(await h.merge(patch));
      h.shipForge.clearIntercepts();
      return code;
    };
    const stored = (await h.shipment())!;
    await h
      .repo()
      .save({ ...stored, stage: "publishing", version: stored.version + 1 }, stored.version);

    expect(await attempt({ actor: "agent", confirmed: false })).toBe("actor-not-allowed");
    expect(await attempt({ confirmed: false })).toBe("confirmation-required");
    expect(await attempt()).toBe("not-published");
    await h.repo().save({ ...stored, version: stored.version + 2 }, stored.version + 1);
    expect(await attempt()).toBe("not-in-ship-phase");
    h.backToShip(1);
    expect(await attempt()).toBe("phase-incomplete");
    h.changes.issues.clear();
    expect(await attempt()).toBe("worktree-dirty");
    h.git.setClean(CAP, true);
    expect(await attempt()).toBe("pull-request-closed");
    closed = false;
    expect(await attempt()).toBe("base-changed");
    h.forge.retarget(REPO, 1, "main");
    expect(await attempt()).toBe("head-moved");
    h.git.addBranch(CAP, "c1");
    expect(await attempt()).toBe("checks-failed");
    h.setChecks(required("pending"));
    expect(await attempt()).toBe("checks-pending");
    h.setChecks([]);
    h.clock.advance(300_000);
    expect(await attempt()).toBe("no-checks");
    expect(sent()).toBe(0);
    expect(await attempt({ withoutChecks: true })).toBe("ok");
  });
});

describe("one merge at a time", () => {
  test("Another change is landing", async () => {
    h.addChange(OTHER, "other", "Other", "o1");
    await h.approve(9, OTHER);
    h.setChecks(GREEN, 2);
    h.git.failNext("updateMain", "dirty");
    expect(must(await h.merge()).stage).toBe("landing");
    const mergeOther = () => h.merge({ changeId: OTHER, headSha: "o1" });
    const refused = await mergeOther();
    expect(refused).toMatchObject({
      ok: false,
      error: { code: "other-merge-in-progress", details: { changeId: CAP } },
    });
    expect(refused.ok ? "" : refused.error.message).toContain("per-ip-cap");
    expect(sent()).toBe(1);
    await h.service.sync();
    expect(must(await mergeOther()).stage).toBe("merged");
  });

  test("two merges at once: one is refused", async () => {
    h.addChange(OTHER, "other", "Other", "o1");
    await h.approve(9, OTHER);
    h.setChecks(GREEN, 2);
    const answer = Promise.withResolvers<void>();
    h.shipForge.intercept("squashMerge", async (run) => {
      await answer.promise;
      return run();
    });
    const first = h.merge();
    const second = h.merge({ changeId: OTHER, headSha: "o1" });
    const winner = await Promise.race([first, second]);
    expect(codeOf(winner)).toBe("other-merge-in-progress");
    answer.resolve();
    expect([codeOf(await first), codeOf(await second)].toSorted()).toEqual([
      "ok",
      "other-merge-in-progress",
    ]);
  });

  test("a merge recorded while the forge is read makes the docs be checked again", async () => {
    h.addChange(OTHER, "other", "Other", "o1");
    await h.approve(9, OTHER);
    h.setChecks(GREEN, 2);
    h.shipForge.intercept("getChecks", async (run) => {
      expect(must(await h.merge({ changeId: OTHER, headSha: "o1" })).stage).toBe("merged");
      h.changes.issues.set(CAP, [{ code: "spec-conflict", message: "m", subject: "Per-IP cap" }]);
      return run();
    });
    expect(codeOf(await h.merge())).toBe("phase-incomplete");
    expect(h.shipForge.calls.filter((c) => c.op === "squashMerge").map((c) => c.args[1])).toEqual([
      2,
    ]);
    expect((await h.shipment())?.stage).toBe("open");
  });

  test.each(["returned", "abandoned"])("Return while the forge is read (%s)", async (move) => {
    h.shipForge.intercept("getChecks", async (run) => {
      await (move === "returned" ? h.returnTo("build") : h.abandon());
      return run();
    });
    expect(codeOf(await h.merge())).toBe("change-moved");
    expect(sent()).toBe(0);
  });

  test("a shipment written in between is decided again", async () => {
    h.shipForge.intercept("getChecks", async (run) => {
      const s = (await h.shipment())!;
      await h.repo().save({ ...s, version: s.version + 1 }, s.version);
      return run();
    });
    expect(must(await h.merge()).stage).toBe("merged");
    expect(h.shipForge.count("getChecks")).toBe(2);
  });

  test("a shipment that keeps moving ends the command with a throw", async () => {
    const moveAndRun = async (run: () => Promise<unknown>) => {
      const s = (await h.shipment())!;
      await h.repo().save({ ...s, version: s.version + 1 }, s.version);
      return run();
    };
    for (let i = 0; i < 3; i++) h.shipForge.intercept("getChecks", moveAndRun);
    await expect(h.merge()).rejects.toThrow("kept changing");
    expect(sent()).toBe(0);
  });
});

describe("squash merge", () => {
  test("Merge is a squash", async () => {
    h.issueLinks.links.set(CAP, [20, 12]);
    must(await h.forge.updatePullRequest(REPO, 1, { title: "Fixes #12" }));
    expect(must(await h.merge())).toMatchObject({ stage: "merged", mergeSha: "squash-1" });
    expect(h.shipForge.calls.filter((c) => c.op === "squashMerge").map((c) => c.args)).toEqual([
      [
        REPO,
        1,
        {
          expectedHeadSha: "c1",
          title: "per-ip-cap: Cap requests per IP (#1)",
          message: "Refs #12\nRefs #20",
        },
      ],
    ]);
  });

  const labelledIssue = async () => {
    h.changes.update(CAP, { fromShaping: true });
    await h.addIssue(12, ["livespec:per-ip-cap"]);
  };

  test("Issue known by its label", async () => {
    await labelledIssue();
    expect(must(await h.merge()).stage).toBe("merged");
    expect(h.shipForge.calls.find((c) => c.op === "squashMerge")?.args[2]).toMatchObject({
      message: "Refs #12",
    });
  });

  test("a failed read of the issues refuses the merge", async () => {
    await labelledIssue();
    h.forge.failNext("listOpenIssues", "rate-limited");
    expect(await h.merge()).toMatchObject({
      ok: false,
      error: { code: "forge-unavailable", details: { code: "rate-limited" } },
    });
    expect((await h.shipment())?.stage).toBe("open");
    expect(sent()).toBe(0);
  });

  test("a merge without a linked issue sends its own message", async () => {
    must(await h.merge());
    expect(h.shipForge.calls.find((c) => c.op === "squashMerge")?.args[2]).toMatchObject({
      message: "No linked issue.",
    });
    expect(h.shipForge.count("listOpenIssues")).toBe(0);
  });

  test("merging is stored before the forge is asked", async () => {
    let stage: string | undefined;
    h.shipForge.intercept("squashMerge", async (run) => {
      stage = (await h.shipment())?.stage;
      return run();
    });
    await h.merge();
    expect(stage).toBe("merging");
  });

  test("Answer lost after the forge merged", async () => {
    h.shipForge.intercept("squashMerge", async (run) => {
      await run();
      return err(domainError("unavailable", "timeout"));
    });
    expect(must(await h.merge())).toMatchObject({ stage: "merged", mergeSha: "squash-1" });
    expect(sent()).toBe(1);
  });

  test("Pull request closed after a lost answer", async () => {
    h.shipForge.intercept("squashMerge", async () => {
      await h.forge.closePullRequest(REPO, 1);
      return err(domainError("unavailable", "timeout"));
    });
    expect(codeOf(await h.merge())).toBe("forge-unavailable");
    expect(await h.shipment()).toMatchObject({ stage: "open", pull: { state: "closed" } });
    expect(await h.returnTo("build")).toBe("done");
    expect((await h.shipment())?.stage).toBe("open");
  });

  test("a pull request deleted before the merge request ends the merge as closed", async () => {
    h.shipForge.intercept("squashMerge", async (run) => {
      await h.shipForge.deletePull(1);
      return run();
    });
    expect(await h.merge()).toMatchObject({
      ok: false,
      error: { code: "merge-refused", details: { code: "not-found" } },
    });
    expect(await h.shipment()).toMatchObject({ stage: "open", pull: { state: "closed" } });
  });

  test.each(["conflict", "rate-limited"] as const)("Forge refuses the merge (%s)", async (code) => {
    h.forge.failNext("squashMerge", code);
    expect(codeOf(await h.merge())).toBe("merge-refused");
    expect(await h.shipment()).toMatchObject({ stage: "open", pull: { state: "open" } });
  });

  test("an outcome that cannot be read stays merging until a synchronisation reads it", async () => {
    h.shipForge.intercept("squashMerge", async (run) => {
      await run();
      h.forge.failNext("getPullRequest", "unavailable");
      return err(domainError("unavailable", "timeout"));
    });
    expect(codeOf(await h.merge())).toBe("forge-unavailable");
    expect((await h.shipment())?.stage).toBe("merging");
    await h.service.sync();
    expect((await h.shipment())?.stage).toBe("merged");
    expect(sent()).toBe(1);
  });

  test("Repeated merge command", async () => {
    const first = must(await h.merge());
    const calls = h.shipForge.calls.length;
    expect(must(await h.merge())).toEqual(first);
    expect(h.shipForge.calls).toHaveLength(calls);
    expect(first.requestId).toBe(gateId(1));
  });

  test("a second click during the merge sends nothing", async () => {
    const [a, b] = await Promise.all([h.merge(), h.merge()]);
    expect([must(a).stage, must(b).stage]).toEqual(["merged", "merged"]);
    expect(sent()).toBe(1);
  });
});
