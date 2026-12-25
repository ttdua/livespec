import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { domainError, err, ok } from "@livespec/contracts";
import { approvalOutdated } from "../../src/domain/problems.ts";
import type { Shipment } from "../../src/domain/shipment.ts";
import {
  CAP,
  GREEN,
  REPO,
  gateId,
  must,
  pullIn,
  setupShipping,
  type Harness,
} from "./test-support.ts";

const BRANCH = "livespec/per-ip-cap";

let h: Harness;
beforeEach(async () => {
  h = await setupShipping();
});
afterEach(() => h.dispose());

const openPulls = async () => {
  const items = await h.forge.listOpenItems(REPO);
  return items.ok ? items.value.map((i) => i.number) : [];
};
const pushedHeads = () => h.git.pushes.map((p) => p.head);

/** Change `per-ip-cap` published as pull request 1, then back in `ship` for a second gate. */
async function publishedOnce() {
  await h.approve(1);
  expect((await h.shipment())?.stage).toBe("open");
}

/** Pull request 1 merged on the forge at head `c1`, unrecorded for `code`. */
async function unrecordedOnce() {
  await publishedOnce();
  h.changes.issues.set(CAP, [{ code: "invalid-docs", message: "text", subject: "Per-IP cap" }]);
  h.forge.mergeOnForge(REPO, 1);
  await h.service.sync();
  expect(await h.shipment()).toMatchObject({ stage: "unrecorded" });
}

describe("publishing on Ship gate approval", () => {
  test("Approval opens the pull request", async () => {
    h.docs.lines = ["- Added requirement: Per-IP cap"];
    h.issueLinks.links.set(CAP, [20, 12]);
    await h.approve(1);
    expect(pushedHeads()).toEqual(["c1"]);
    expect(await openPulls()).toEqual([1]);
    const pr = await h.pullRequest();
    expect(pr).toMatchObject({
      head: "livespec/per-ip-cap",
      base: "main",
      title: "per-ip-cap: Cap requests per IP",
    });
    expect(pr.body).toContain("- Added requirement: Per-IP cap\n\nRefs #12\nRefs #20");
    expect(await h.shipment()).toMatchObject({
      stage: "open",
      requestId: gateId(1),
      approvedHead: "c1",
      pull: { number: 1, headSha: "c1", base: "main", state: "open", pushedAt: h.clock.now() },
    });
  });

  test("Issue known by its label", async () => {
    h.changes.update(CAP, { fromShaping: true });
    h.issueLinks.links.set(CAP, [30]);
    await h.addIssue(12, ["livespec:per-ip-cap"]);
    await h.addIssue(13, ["livespec:other"]);
    await h.approve(1);
    expect((await h.pullRequest(14)).body).toEndWith("No spec change.\n\nRefs #12\nRefs #30");
  });

  test("a failed read of the issues is a problem until it succeeds", async () => {
    h.changes.update(CAP, { fromShaping: true });
    await h.addIssue(12, ["livespec:per-ip-cap"]);
    h.forge.failNext("listOpenIssues", "rate-limited");
    await h.approve(1);
    expect(await h.shipment()).toMatchObject({
      stage: "publishing",
      problem: { step: "publish", code: "rate-limited" },
    });
    expect(h.shipForge.count("createPullRequest")).toBe(0);
    await h.service.sync();
    expect((await h.shipment())?.stage).toBe("open");
    expect((await h.pullRequest(13)).body).toContain("Refs #12");
  });

  test("a repository without issues is published with the linked ones", async () => {
    h.changes.update(CAP, { fromShaping: true });
    h.issueLinks.links.set(CAP, [30]);
    h.forge.failNext("listOpenIssues", "not-found");
    h.forge.failNext("listOpenIssues", "not-found");
    await h.approve(1);
    expect((await h.pullRequest()).body).toEndWith("Refs #30");
  });

  test("a change without links or a Shaping is published without an issue call", async () => {
    await publishedOnce();
    expect(h.shipForge.calls.map((c) => c.op)).toEqual(["createPullRequest"]);
  });

  test("Second approval updates the same pull request", async () => {
    await publishedOnce();
    await h.returnTo("build");
    h.git.commit(CAP, "c2");
    h.changes.update(CAP, { summary: "Cap per IP and user" });
    h.backToShip();
    h.clock.advance(60_000);
    await h.approve(2);
    expect(pushedHeads()).toEqual(["c1", "c2"]);
    expect(await openPulls()).toEqual([1]);
    const pr = await h.pullRequest();
    expect(pr.title).toBe("per-ip-cap: Cap per IP and user");
    expect(pr.body).toContain("Cap per IP and user");
    expect(await h.shipment()).toMatchObject({
      stage: "open",
      requestId: gateId(2),
      pull: { number: 1, headSha: "c2", pushedAt: h.clock.now() },
    });
  });

  test("New gate in the same iteration publishes again", async () => {
    await publishedOnce();
    h.git.commit(CAP, "c2");
    await h.approve(2);
    expect(pushedHeads()).toEqual(["c1", "c2"]);
  });

  test("an approval that was published is not published again", async () => {
    await publishedOnce();
    await h.service.publishApproved(CAP);
    await h.service.sync();
    expect(pushedHeads()).toEqual(["c1"]);
  });

  test("Unapproved gate publishes nothing", async () => {
    h.gates.open(CAP, gateId(1));
    await h.service.sync();
    expect(h.git.pushes).toEqual([]);
    expect(await h.shipment()).toBeUndefined();
  });

  test("Pull request closed on the forge is replaced", async () => {
    await publishedOnce();
    await h.forge.closePullRequest(REPO, 1);
    h.git.commit(CAP, "c2");
    await h.approve(2);
    expect(await openPulls()).toEqual([2]);
    expect(pullIn(await h.shipment())).toMatchObject({ number: 2, state: "open" });
  });
});

describe("approval after the pull request was merged", () => {
  test.each(["the watcher", "the approval"])(
    "Remaining commits get their own pull request (%s sees the merge first)",
    async (first) => {
      await publishedOnce();
      h.git.commit(CAP, "c2");
      h.forge.mergeOnForge(REPO, 1);
      if (first === "the watcher") {
        await h.service.sync();
        expect(await h.shipment()).toMatchObject({
          stage: "unrecorded",
          problem: { code: "head-moved" },
        });
      }
      await h.approve(2);
      const s = await h.shipment();
      expect(s).toMatchObject({ stage: "open", pull: { number: 2, headSha: "c2" } });
      expect(s?.problem).toBeUndefined();
      expect(h.changes.recorded).toEqual([]);
    },
  );

  test.each(["the watcher", "the approval"])(
    "Second pull request fails once (%s sees the merge first)",
    async (first) => {
      await publishedOnce();
      h.git.commit(CAP, "c2");
      h.forge.mergeOnForge(REPO, 1);
      if (first === "the watcher") await h.service.sync();
      h.forge.failNext("createPullRequest", "unavailable");
      await h.approve(2);
      expect(await h.shipment()).toMatchObject({
        stage: "publishing",
        problem: { step: "publish", code: "unavailable" },
      });
      await h.service.sync();
      expect(await h.shipment()).toMatchObject({ stage: "open", pull: { number: 2 } });
      expect(h.changes.recorded).toEqual([]);
    },
  );

  test("Approval after the docs were repaired", async () => {
    await unrecordedOnce();
    await h.returnTo("define");
    h.changes.issues.clear();
    h.backToShip();
    await h.approve(2);
    expect(await h.shipment()).toMatchObject({ stage: "merged", mergeSha: "squash-1" });
    expect(h.changes.recorded).toEqual([{ id: CAP, sha: "squash-1" }]);
    expect(h.shipForge.count("createPullRequest")).toBe(1);
  });

  test("an unreadable branch head after a new approval keeps the merged pull request", async () => {
    await unrecordedOnce();
    const { approvedHead: _head, ...before } = (await h.shipment())!;
    h.changes.issues.clear();
    h.git.failNext("head", "git-failed");
    await h.approve(2);
    expect(await h.shipment()).toEqual({
      ...before,
      requestId: gateId(2),
      problem: approvalOutdated,
      version: before.version + 1,
    } as Shipment);
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ stage: "merged", mergeSha: "squash-1" });
  });

  test("an approval that met the merged head does not cover a later commit", async () => {
    await unrecordedOnce();
    await h.approve(2);
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      requestId: gateId(2),
      approvedHead: "c1",
      problem: { code: "phase-incomplete" },
    });
    h.git.commit(CAP, "c2");
    await h.service.sync();
    expect(pushedHeads()).toEqual(["c1"]);
    expect((await h.shipment())?.stage).toBe("unrecorded");
    await h.approve(3);
    expect(await h.shipment()).toMatchObject({ stage: "open", pull: { number: 2 } });
  });

  test("a merge at the head of our own export lands instead of being forgotten", async () => {
    await publishedOnce();
    h.git.commit(CAP, "c2");
    h.git.exports = true;
    h.forge.failNext("updatePullRequest", "unavailable");
    await h.approve(2);
    expect((await h.pullRequest()).headSha).toBe("export-2");
    h.forge.mergeOnForge(REPO, 1);
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ stage: "merged", pull: { number: 1 } });
  });

  test("Commit after an approval during the landing", async () => {
    await publishedOnce();
    h.forge.mergeOnForge(REPO, 1);
    h.git.failNext("updateMain", "dirty");
    await h.service.sync();
    h.git.commit(CAP, "c2");
    await h.approve(2);
    expect(await h.shipment()).toMatchObject({
      stage: "landing",
      requestId: gateId(2),
      approvedHead: "c2",
      problem: { step: "main-clone", code: "dirty" },
    });
    h.git.commit(CAP, "c3");
    for (let i = 0; i < 2; i++) {
      await h.service.sync();
      expect(await h.shipment()).toMatchObject({
        stage: "unrecorded",
        problem: { step: "record", code: "head-moved" },
      });
      expect(pushedHeads()).toEqual(["c1"]);
    }
    await h.approve(3);
    expect(await h.shipment()).toMatchObject({
      stage: "open",
      approvedHead: "c3",
      pull: { number: 2, headSha: "c3" },
    });
  });

  /** Pull request 1 merged at `c1` and `landing`, as the main clone is dirty. */
  const landingDirty = async () => {
    await publishedOnce();
    h.forge.mergeOnForge(REPO, 1);
    h.git.failNext("updateMain", "dirty");
    await h.service.sync();
    expect((await h.shipment())?.stage).toBe("landing");
  };
  const syncTwice = async () => {
    for (let i = 0; i < 2; i++) await h.service.sync();
  };
  const expectNothingPublished = async () => {
    expect(await h.shipment()).toMatchObject({ stage: "unrecorded", pull: { number: 1 } });
    expect(pushedHeads()).toEqual(["c1"]);
    expect(h.shipForge.count("createPullRequest")).toBe(1);
  };

  test("Approval during the landing is not lost", async () => {
    await landingDirty();
    h.git.commit(CAP, "c2");
    await h.approve(2);
    expect(pushedHeads()).toEqual(["c1"]);
    await syncTwice();
    const s = await h.shipment();
    expect(s).toMatchObject({
      stage: "open",
      requestId: gateId(2),
      approvedHead: "c2",
      pull: { number: 2, headSha: "c2" },
    });
    expect(s?.problem).toBeUndefined();
    expect(pushedHeads()).toEqual(["c1", "c2"]);
    expect(h.changes.recorded).toEqual([]);
  });

  test("an approval that a landing overtook while its publish failed is published", async () => {
    await publishedOnce();
    h.git.commit(CAP, "c2");
    h.git.failNext("exportAndPush", "push-rejected");
    await h.approve(2);
    h.git.failNext("exportAndPush", "push-rejected");
    h.shipForge.intercept("getPullRequest", (run) => run());
    h.shipForge.intercept("getPullRequest", async (run) => {
      h.forge.mergeOnForge(REPO, 1);
      return run();
    });
    await h.service.sync();
    await expectNothingPublished();
    expect(await h.shipment()).toMatchObject({
      requestId: gateId(2),
      approvedHead: "c2",
      problem: { step: "record", code: "head-moved" },
    });
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ stage: "open", pull: { number: 2 } });
    expect(pushedHeads()).toEqual(["c1", "c2"]);
  });

  test("an approval stored during the landing without a head is never published", async () => {
    await landingDirty();
    h.git.commit(CAP, "c2");
    h.git.failNext("head", "git-failed");
    await h.approve(2);
    await syncTwice();
    await expectNothingPublished();
    expect((await h.shipment())?.approvedHead).toBeUndefined();
    await h.approve(3);
    expect(await h.shipment()).toMatchObject({ stage: "open", pull: { number: 2 } });
  });

  test("only our export after the merged head opens no pull request", async () => {
    await landingDirty();
    h.git.commitExport(CAP, "e1");
    await h.approve(2);
    expect((await h.shipment())?.approvedHead).toBe("e1");
    await syncTwice();
    await expectNothingPublished();
  });

  test("a change that returned publishes no approval stored during its landing", async () => {
    await landingDirty();
    h.git.commit(CAP, "c2");
    await h.approve(2);
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ stage: "unrecorded", approvedHead: "c2" });
    expect(await h.returnTo("build")).toBe("done");
    await syncTwice();
    await expectNothingPublished();
    h.backToShip();
    await syncTwice();
    await expectNothingPublished();
  });

  test.each([1, 2])(
    "a failed read %d of the commits publishes nothing until the next synchronisation",
    async (failing) => {
      await landingDirty();
      h.git.commit(CAP, "c2");
      await h.approve(2);
      await h.service.sync();
      const read = h.git.hasOtherCommits.bind(h.git);
      let reads = 0;
      h.git.hasOtherCommits = async (id, since) => {
        if (++reads === failing) h.git.failNext("hasOtherCommits", "git-failed");
        return read(id, since);
      };
      await h.service.sync();
      await expectNothingPublished();
      expect(h.logger.logs.filter((l) => l.level === "warn").at(-1)?.fields).toEqual({
        changeId: CAP,
        code: "git-failed",
      });
      await h.service.sync();
      expect(await h.shipment()).toMatchObject({ stage: "open", pull: { number: 2 } });
    },
  );

  test("a published approval is not published again when the forge merged a head we never had", async () => {
    await publishedOnce();
    h.forge.setBranchHead(REPO, "livespec/per-ip-cap", "forge-update");
    h.forge.mergeOnForge(REPO, 1);
    await syncTwice();
    await expectNothingPublished();
    expect(await h.shipment()).toMatchObject({ problem: { code: "head-moved" } });
  });

  /** Pull request 1 `merging`, its merge request and the read of its outcome unanswered. */
  const mergingUnknown = async () => {
    await publishedOnce();
    h.setChecks(GREEN);
    const unavailable = async () => err(domainError("unavailable", "no answer"));
    h.shipForge.intercept("squashMerge", unavailable);
    h.shipForge.intercept("getPullRequest", (run) => run());
    h.shipForge.intercept("getPullRequest", unavailable);
    expect(await h.merge()).toMatchObject({ error: { code: "forge-unavailable" } });
    expect((await h.shipment())?.stage).toBe("merging");
  };

  test.each(["c1", "c2"])(
    "an approval of %s during a merge that ends open is published",
    async (approved) => {
      await mergingUnknown();
      if (approved === "c2") h.git.commit(CAP, "c2");
      h.forge.failNext("getPullRequest", "unavailable");
      await h.approve(2);
      await h.service.sync();
      expect(await h.shipment()).toMatchObject({
        stage: "merging",
        requestId: gateId(2),
        approvedHead: approved,
        approvalWaiting: true,
      });
      expect(pushedHeads()).toEqual(["c1"]);
      await h.restart().sync();
      const s = await h.shipment();
      expect(s).toMatchObject({ stage: "open", approvedHead: approved, pull: { number: 1 } });
      expect(s?.problem).toBeUndefined();
      expect(s).not.toHaveProperty("approvalWaiting");
      expect(pushedHeads()).toEqual(["c1", approved]);
    },
  );

  test("a commit after an approval during a merge that ends open needs a new gate", async () => {
    await mergingUnknown();
    await h.approve(2);
    h.git.commit(CAP, "c2");
    for (let i = 0; i < 2; i++) {
      await h.service.sync();
      expect(await h.shipment()).toMatchObject({
        stage: "publishing",
        approvedHead: "c1",
        problem: { step: "publish", code: "approval-outdated" },
      });
    }
    expect(pushedHeads()).toEqual(["c1"]);
    expect(await h.merge({ headSha: "c2" })).toMatchObject({ error: { code: "not-published" } });
    await h.approve(3);
    expect(await h.shipment()).toMatchObject({ stage: "open", approvedHead: "c2" });
  });

  test("an approval during a merge whose branch head cannot be read covers nothing", async () => {
    await mergingUnknown();
    h.git.failNext("head", "git-failed");
    await h.approve(2);
    await h.service.sync();
    const s = await h.shipment();
    expect(s).toMatchObject({ stage: "publishing", problem: { code: "approval-outdated" } });
    expect(s?.approvedHead).toBeUndefined();
    expect(pushedHeads()).toEqual(["c1"]);
  });

  test("an approval during a merge that closed the pull request opens another one", async () => {
    await mergingUnknown();
    await h.approve(2);
    await h.forge.closePullRequest(REPO, 1);
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ stage: "open", pull: { number: 2 } });
  });

  test("a merge that ends merged lands with the approval stored during it", async () => {
    await mergingUnknown();
    await h.approve(2);
    h.forge.mergeOnForge(REPO, 1);
    await h.service.sync();
    const s = await h.shipment();
    expect(s).toMatchObject({ stage: "merged", requestId: gateId(2), approvedHead: "c1" });
    expect(s?.problem).toBeUndefined();
    expect(s).not.toHaveProperty("approvalWaiting");
    expect(pushedHeads()).toEqual(["c1"]);
  });

  test.each(["merging", "landing"] as const)("a %s shipment is not published", async (stage) => {
    await publishedOnce();
    const s = (await h.shipment())!;
    const pull = pullIn(s);
    const next =
      stage === "merging"
        ? { ...s, stage, pull, version: s.version + 1 }
        : { ...s, stage, pull, mergeSha: "m", version: s.version + 1 };
    await h.repo().save(next, s.version);
    h.git.commit(CAP, "c2");
    await h.approve(2);
    expect(await h.shipment()).toMatchObject({
      stage,
      pull,
      requestId: gateId(2),
      approvedHead: "c2",
    });
    expect(pushedHeads()).toEqual(["c1"]);
  });
});

describe("only approved work is published", () => {
  test("Commit after a failed publish", async () => {
    h.forge.failNext("createPullRequest", "unavailable");
    await h.approve(1);
    h.git.commit(CAP, "c2");
    await h.service.sync();
    expect(pushedHeads()).toEqual(["c1"]);
    expect(await h.shipment()).toMatchObject({
      stage: "publishing",
      problem: { step: "publish", code: "approval-outdated" },
    });
    await h.approve(2);
    expect(pushedHeads()).toEqual(["c1", "c2"]);
    expect(await h.shipment()).toMatchObject({ stage: "open", approvedHead: "c2" });
  });

  test("Forge down at the second approval", async () => {
    await publishedOnce();
    h.git.commit(CAP, "c2");
    h.forge.failNext("getPullRequest", "unavailable");
    await h.approve(2);
    expect(await h.shipment()).toMatchObject({
      stage: "publishing",
      approvedHead: "c2",
      problem: { code: "unavailable" },
    });
    h.git.commit(CAP, "c3");
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ problem: { code: "approval-outdated" } });
    expect(pushedHeads()).toEqual(["c1"]);
  });

  test("a commit made during the search for a lost pull request is not pushed", async () => {
    h.forge.failNext("createPullRequest", "unavailable");
    await h.approve(1);
    h.shipForge.intercept("searchItems", async (run) => {
      h.git.commit(CAP, "c2");
      return run();
    });
    await h.service.sync();
    expect(h.shipForge.count("searchItems")).toBe(1);
    expect(pushedHeads()).toEqual(["c1"]);
    expect(await h.shipment()).toMatchObject({
      stage: "publishing",
      approvedHead: "c1",
      problem: { step: "publish", code: "approval-outdated" },
    });
  });

  test("Export commit does not outdate the approval", async () => {
    h.git.exports = true;
    h.git.failNext("exportAndPush", "push-rejected");
    await h.approve(1);
    expect(await h.shipment()).toMatchObject({ problem: { code: "push-rejected" } });
    await h.service.sync();
    expect(pushedHeads()).toEqual(["export-1"]);
    expect(await h.shipment()).toMatchObject({ stage: "open", approvedHead: "c1" });
  });

  test("Return during a failing publish", async () => {
    h.git.failNext("exportAndPush", "push-rejected");
    await h.approve(1);
    await h.returnTo("build");
    await h.service.sync();
    await h.service.publishApproved(CAP);
    expect(h.git.pushes).toEqual([]);
  });

  test("Branch head unreadable at the approval", async () => {
    h.git.failNext("head", "git-failed");
    await h.approve(1);
    const s = await h.shipment();
    expect(s).toMatchObject({ stage: "publishing", problem: { code: "git-failed" } });
    expect(s?.approvedHead).toBeUndefined();
    expect(h.shipForge.calls).toEqual([]);
    h.git.commit(CAP, "c2");
    await h.service.sync();
    const outdated = await h.shipment();
    expect(outdated).toMatchObject({
      stage: "publishing",
      problem: { step: "publish", code: "approval-outdated" },
    });
    expect(outdated?.approvedHead).toBeUndefined();
    expect(h.git.pushes).toEqual([]);
    expect(await openPulls()).toEqual([]);
    expect(await h.merge({ headSha: "c2" })).toMatchObject({ error: { code: "not-published" } });
    await h.approve(2);
    expect(pushedHeads()).toEqual(["c2"]);
    expect(await h.shipment()).toMatchObject({ stage: "open", approvedHead: "c2" });
  });

  test("Branch head unreadable after a merge", async () => {
    await unrecordedOnce();
    h.changes.issues.clear();
    h.git.failNext("head", "git-failed");
    await h.approve(2);
    h.git.commit(CAP, "c2");
    await h.service.sync();
    expect(pushedHeads()).toEqual(["c1"]);
    expect(await openPulls()).toEqual([]);
    const s = await h.shipment();
    expect(s).toMatchObject({
      stage: "unrecorded",
      requestId: gateId(2),
      pull: { number: 1, state: "merged" },
      mergeSha: "squash-1",
      problem: { step: "publish", code: "approval-outdated" },
    });
    expect(s?.approvedHead).toBeUndefined();
    expect(h.changes.recorded).toEqual([]);
    await h.approve(3);
    expect(pushedHeads()).toEqual(["c1", "c2"]);
    expect(await h.shipment()).toMatchObject({
      stage: "open",
      approvedHead: "c2",
      pull: { number: 2, headSha: "c2" },
    });
  });

  test("an approval whose head was never read stays outdated without a commit and after a restart", async () => {
    h.git.failNext("head", "git-failed");
    await h.approve(1);
    for (const service of [h.service, h.restart()]) {
      await service.sync();
      expect(await h.shipment()).toMatchObject({ problem: { code: "approval-outdated" } });
    }
    const outdated = await h.shipment();
    h.git.failNext("head", "git-failed");
    await h.service.sync();
    expect(await h.shipment()).toEqual(outdated);
    expect(h.git.pushes).toEqual([]);
  });

  test("a pull request merged under an approval whose head was never read lands", async () => {
    await publishedOnce();
    h.git.failNext("head", "git-failed");
    await h.approve(2);
    h.forge.mergeOnForge(REPO, 1);
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ stage: "merged", mergeSha: "squash-1" });
  });

  test("other work merged under an approval whose head was never read is unrecorded", async () => {
    await publishedOnce();
    h.git.commit(CAP, "c2");
    h.git.failNext("head", "git-failed");
    await h.approve(2);
    h.forge.mergeOnForge(REPO, 1);
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      pull: { number: 1 },
      problem: { code: "head-moved" },
    });
    expect(pushedHeads()).toEqual(["c1"]);
  });

  test("the approved head is stored before the forge is called", async () => {
    let seen: unknown;
    h.shipForge.intercept("createPullRequest", async (run) => {
      seen = await h.shipment();
      return run();
    });
    await h.approve(1);
    expect(seen).toMatchObject({ stage: "publishing", approvedHead: "c1" });
  });
});

describe("an approval that waits for other work on its change", () => {
  /** Resolves once the branch head was read `times` more times. */
  const headReads = (times = 1) => {
    const { promise, resolve } = Promise.withResolvers<void>();
    const read = h.git.head.bind(h.git);
    let left = times;
    h.git.head = async (id) => {
      const head = await read(id);
      if (--left === 0) resolve();
      return head;
    };
    return promise;
  };

  /** Pull request 1 `merging`; `refuse` lets the forge answer that it does not merge. */
  const heldMerge = async () => {
    await publishedOnce();
    h.setChecks(GREEN);
    const asked = Promise.withResolvers<void>();
    const answer = Promise.withResolvers<void>();
    h.shipForge.intercept("squashMerge", async () => {
      asked.resolve();
      await answer.promise;
      return err(domainError("conflict", "refused"));
    });
    const merging = h.merge();
    await asked.promise;
    return {
      refuse: async () => {
        answer.resolve();
        expect(await merging).toMatchObject({ error: { code: "merge-refused" } });
      },
    };
  };

  const expectOutdated = async () => {
    expect(await h.shipment()).toMatchObject({
      stage: "publishing",
      requestId: gateId(2),
      approvedHead: "c2",
      problem: { step: "publish", code: "approval-outdated" },
    });
    expect(pushedHeads()).toEqual(["c1"]);
  };

  test("Commit while the approval waits for a running merge", async () => {
    const { refuse } = await heldMerge();
    h.git.commit(CAP, "c2");
    const read = headReads();
    const approving = h.approve(2);
    await read;
    h.git.commit(CAP, "c3");
    await refuse();
    await approving;
    await expectOutdated();
    await h.service.sync();
    await expectOutdated();
  });

  test("a commit while a synchronisation waits with the approval is not published", async () => {
    const { refuse } = await heldMerge();
    h.git.commit(CAP, "c2");
    h.gates.approve(CAP, gateId(2));
    const read = headReads();
    const syncing = h.service.sync();
    await read;
    h.git.commit(CAP, "c3");
    await refuse();
    await syncing;
    await expectOutdated();
  });

  test("the later of two entries for one approval does not approve a later commit", async () => {
    const { refuse } = await heldMerge();
    h.git.commit(CAP, "c2");
    h.gates.approve(CAP, gateId(2));
    const read = headReads();
    const syncing = h.service.sync();
    await read;
    h.git.commit(CAP, "c3");
    const approving = h.service.publishApproved(CAP);
    await refuse();
    await Promise.all([syncing, approving]);
    await expectOutdated();
  });

  test("a branch that is unreadable after the wait keeps the approved head", async () => {
    await unrecordedOnce();
    h.git.commit(CAP, "c2");
    const read = h.git.head.bind(h.git);
    h.git.head = async (id) => {
      h.git.head = read;
      const head = await read(id);
      h.git.failNext("head", "git-failed");
      return head;
    };
    await h.approve(2);
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      requestId: gateId(2),
      approvedHead: "c2",
      pull: { number: 1 },
    });
    expect(h.logger.logs.at(-1)).toMatchObject({
      level: "warn",
      fields: { changeId: CAP, code: "git-failed" },
    });
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ stage: "open", pull: { number: 2, headSha: "c2" } });
  });

  test("an approval that waited without a later commit is published", async () => {
    const { refuse } = await heldMerge();
    h.git.commit(CAP, "c2");
    const read = headReads();
    const approving = h.approve(2);
    await read;
    await refuse();
    await approving;
    expect(await h.shipment()).toMatchObject({ stage: "open", approvedHead: "c2" });
    expect(pushedHeads()).toEqual(["c1", "c2"]);
  });

  test("a head that is unreadable before the wait is not read again after it", async () => {
    const { refuse } = await heldMerge();
    h.git.failNext("head", "git-failed");
    const read = headReads();
    const approving = h.approve(2);
    await read;
    h.git.commit(CAP, "c2");
    await refuse();
    await approving;
    await h.service.sync();
    const s = await h.shipment();
    expect(s).toMatchObject({ stage: "publishing", problem: { code: "approval-outdated" } });
    expect(s?.approvedHead).toBeUndefined();
    expect(pushedHeads()).toEqual(["c1"]);
  });

  test("a commit while the approval waits for the main clone is not published", async () => {
    await publishedOnce();
    h.forge.mergeOnForge(REPO, 1);
    const asked = Promise.withResolvers<void>();
    const answer = Promise.withResolvers<void>();
    const update = h.git.updateMain.bind(h.git);
    h.git.updateMain = async () => {
      h.git.updateMain = update;
      asked.resolve();
      await answer.promise;
      return err(domainError("dirty", "arranged"));
    };
    const landing = h.service.sync();
    await asked.promise;
    h.git.commit(CAP, "c2");
    const read = headReads();
    const approving = h.approve(2);
    await read;
    h.git.commit(CAP, "c3");
    answer.resolve();
    await Promise.all([landing, approving]);
    expect(await h.shipment()).toMatchObject({ stage: "landing", approvedHead: "c2" });
    for (let i = 0; i < 2; i++) await h.service.sync();
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      problem: { code: "head-moved" },
    });
    expect(pushedHeads()).toEqual(["c1"]);
  });

  test("a gate approved during the wait is published with its own head", async () => {
    const { refuse } = await heldMerge();
    h.git.commit(CAP, "c2");
    const first = headReads();
    const approvingFirst = h.approve(2);
    await first;
    h.git.commit(CAP, "c3");
    const second = headReads();
    const approvingSecond = h.approve(3);
    await second;
    await refuse();
    await Promise.all([approvingFirst, approvingSecond]);
    expect(await h.shipment()).toMatchObject({
      stage: "open",
      requestId: gateId(3),
      approvedHead: "c3",
    });
    expect(pushedHeads()).toEqual(["c1", "c3"]);
  });

  test("a commit after an approval of the merged head keeps the merged pull request", async () => {
    await unrecordedOnce();
    const read = h.git.head.bind(h.git);
    h.git.head = async (id) => {
      h.git.head = read;
      const head = await read(id);
      h.git.commit(CAP, "c2");
      return head;
    };
    await h.approve(2);
    for (let i = 0; i < 2; i++) {
      expect(await h.shipment()).toMatchObject({
        stage: "unrecorded",
        approvedHead: "c1",
        pull: { number: 1 },
        problem: { code: "head-moved" },
      });
      await h.service.sync();
    }
    expect(pushedHeads()).toEqual(["c1"]);
  });
});

describe("publishing survives failures and stops", () => {
  test("Dirty worktree blocks the publish", async () => {
    h.git.setClean(CAP, false);
    await h.approve(1);
    expect(await openPulls()).toEqual([]);
    expect(await h.shipment()).toMatchObject({ stage: "publishing", problem: { code: "dirty" } });
    h.git.setClean(CAP, true);
    await h.service.sync();
    const s = await h.shipment();
    expect(s).toMatchObject({ stage: "open", pull: { number: 1 } });
    expect(s?.problem).toBeUndefined();
  });

  test("Pull request created before a stop is found again", async () => {
    h.shipForge.intercept("createPullRequest", async (run) => {
      await run();
      throw new Error("stopped");
    });
    await expect(h.approve(1)).rejects.toThrow("stopped");
    expect((await h.shipment())?.pull).toBeUndefined();
    h.forge.failNext("createPullRequest", "conflict");
    await h.restart().sync();
    expect(await h.shipment()).toMatchObject({ stage: "open", pull: { number: 1 } });
    expect(await openPulls()).toEqual([1]);
  });

  /** Pull request 1 created and merged on the forge, with the application stopped before storing it. */
  const mergedBeforeStored = async () => {
    h.shipForge.intercept("createPullRequest", async (run) => {
      await run();
      h.forge.mergeOnForge(REPO, 1);
      throw new Error("stopped");
    });
    await expect(h.approve(1)).rejects.toThrow("stopped");
    expect((await h.shipment())?.pull).toBeUndefined();
  };

  test("Pull request merged before it was stored", async () => {
    h.git.exports = true;
    await mergedBeforeStored();
    await h.restart().sync();
    expect(await h.shipment()).toMatchObject({
      stage: "merged",
      mergeSha: "squash-1",
      pull: { number: 1, headSha: "export-1" },
    });
    expect(h.changes.recorded).toEqual([{ id: CAP, sha: "squash-1" }]);
    expect(h.shipForge.count("createPullRequest")).toBe(1);
    expect(pushedHeads()).toEqual(["export-1"]);
    expect(h.shipForge.calls.find((c) => c.op === "searchItems")?.args).toEqual([
      REPO,
      "per-ip-cap",
    ]);
  });

  test.each([
    ["livespec/other", { stage: "open", pull: { number: 2 } }],
    [BRANCH, { stage: "publishing", problem: { code: "unavailable" } }],
  ])("Unreadable pull request of another branch: %s", async (head, expected) => {
    h.forge.setBranchHead(REPO, "livespec/other", "o1");
    const pr = { title: "per-ip-cap follow-up", body: "", head: "livespec/other", base: "main" };
    must(await h.forge.createPullRequest(REPO, pr));
    h.forge.mergeOnForge(REPO, 1);
    h.forge.failNext("createPullRequest", "unavailable");
    await h.approve(1);
    expect(await h.shipment()).toMatchObject({ stage: "publishing" });
    h.shipForge.intercept("getPullRequest", async () =>
      err(domainError("unavailable", "the merged head is not readable", { head })),
    );
    await h.service.sync();
    expect(await h.shipment()).toMatchObject(expected);
  });

  test("a merged pull request is searched for by every attempt after an unfinished one", async () => {
    h.forge.failNext("createPullRequest", "unavailable");
    await h.approve(1);
    expect(h.shipForge.count("searchItems")).toBe(0);
    h.forge.failNext("createPullRequest", "unavailable");
    await h.approve(2);
    expect(h.shipForge.count("searchItems")).toBe(1);
    await h.service.sync();
    expect(h.shipForge.count("searchItems")).toBe(2);
    await h.approve(3);
    expect(h.shipForge.count("searchItems")).toBe(2);
  });

  test("a new approval of the same head lands a merged pull request that was never stored", async () => {
    await mergedBeforeStored();
    h.forge.failNext("searchItems", "unavailable");
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ problem: { code: "unavailable" } });
    await h.approve(2);
    expect(await h.shipment()).toMatchObject({ stage: "merged", pull: { number: 1 } });
    expect(h.shipForge.count("createPullRequest")).toBe(1);
    expect(pushedHeads()).toEqual(["c1"]);
  });

  test.each(["the same", "a new"])(
    "a replacement merged before it was stored lands under %s approval",
    async (which) => {
      await publishedOnce();
      await h.forge.closePullRequest(REPO, 1);
      h.git.commit(CAP, "c2");
      h.shipForge.intercept("createPullRequest", async (run) => {
        await run();
        h.forge.mergeOnForge(REPO, 2);
        throw new Error("stopped");
      });
      await expect(h.approve(2)).rejects.toThrow("stopped");
      expect(h.shipForge.count("searchItems")).toBe(0);
      expect((await h.shipment())?.pull).toMatchObject({ number: 1, state: "closed" });
      await (which === "a new" ? h.approve(3) : h.service.sync());
      expect(await h.shipment()).toMatchObject({ stage: "merged", pull: { number: 2 } });
      expect(h.shipForge.count("createPullRequest")).toBe(2);
      expect(pushedHeads()).toEqual(["c1", "c2"]);
    },
  );

  test("a merged pull request is not searched for under an outdated approval", async () => {
    await mergedBeforeStored();
    h.git.commit(CAP, "c2");
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ problem: { code: "approval-outdated" } });
    expect(h.shipForge.count("searchItems")).toBe(0);
    expect(h.changes.recorded).toEqual([]);
  });

  test.each(["searchItems", "getPullRequest"] as const)(
    "a failed %s of the search for a merged pull request is a problem until it succeeds",
    async (op) => {
      await mergedBeforeStored();
      h.forge.failNext(op, "rate-limited");
      await h.service.sync();
      expect(await h.shipment()).toMatchObject({
        stage: "publishing",
        problem: { step: "publish", code: "rate-limited" },
      });
      expect(pushedHeads()).toEqual(["c1"]);
      await h.service.sync();
      expect((await h.shipment())?.stage).toBe("merged");
    },
  );

  const ownPull = async (head: string, sha: string) => {
    h.forge.setBranchHead(REPO, head, sha);
    const pr = { title: "per-ip-cap: Cap requests per IP", body: "", head, base: "main" };
    expect((await h.forge.createPullRequest(REPO, pr)).ok).toBe(true);
  };

  test.each([
    [
      "from a fork",
      async () => {
        const pr = { title: "per-ip-cap: theirs", body: "", head: BRANCH, base: "main" };
        h.forge.openForkPull(REPO, pr);
        h.forge.mergeOnForge(REPO, 1);
        h.shipForge.intercept("getPullRequest", async () =>
          ok({ ...(await h.pullRequest()), headSha: "c1" }),
        );
      },
    ],
    [
      "with another head sha",
      async () => {
        await ownPull(BRANCH, "c0");
        h.forge.mergeOnForge(REPO, 1);
      },
    ],
    [
      "from another head branch",
      async () => {
        await ownPull("livespec/per-ip-cap-2", "c1");
        h.forge.mergeOnForge(REPO, 1);
      },
    ],
    [
      "that was merged into another branch",
      async () => {
        await ownPull(BRANCH, "c1");
        h.forge.retarget(REPO, 1, "release");
        h.forge.mergeOnForge(REPO, 1);
      },
    ],
    [
      "that was closed unmerged",
      async () => {
        await ownPull(BRANCH, "c1");
        await h.forge.closePullRequest(REPO, 1);
      },
    ],
  ])("a pull request %s is not taken by a repeated attempt", async (_which, arrange) => {
    h.git.failNext("exportAndPush", "push-rejected");
    await h.approve(1);
    await arrange();
    await h.service.sync();
    expect(h.shipForge.count("searchItems")).toBe(1);
    expect(await h.shipment()).toMatchObject({ stage: "open", pull: { number: 2 } });
    expect(h.changes.recorded).toEqual([]);
  });

  test.each([
    ["an abandoned", () => h.abandon(), { stage: "abandoned" }],
    [
      "a returned",
      () => h.returnTo("build"),
      { stage: "unrecorded", problem: { code: "not-in-ship-phase" } },
    ],
  ] as const)(
    "%s change does not land through the search for a merged pull request",
    async (_which, close, expected) => {
      await mergedBeforeStored();
      h.shipForge.intercept("searchItems", async (run) => {
        await close();
        return run();
      });
      await h.service.sync();
      expect(await h.shipment()).toMatchObject(expected);
      expect(h.changes.recorded).toEqual([]);
    },
  );

  test("a conflict without a pull request of the branch is a problem", async () => {
    h.forge.failNext("createPullRequest", "conflict");
    await h.approve(1);
    expect(await h.shipment()).toMatchObject({
      stage: "publishing",
      problem: { step: "publish", code: "conflict" },
    });
  });

  test("a project without a connected forge is a problem until it is connected", async () => {
    h.shipForge.failure = "not-connected";
    await h.approve(1);
    expect(await h.shipment()).toMatchObject({ problem: { code: "not-connected" } });
    expect(h.git.pushes).toEqual([]);
    h.shipForge.failure = undefined;
    await h.service.sync();
    expect((await h.shipment())?.stage).toBe("open");
  });

  test("Abandoned during the publish", async () => {
    h.shipForge.intercept("createPullRequest", async (run) => {
      await h.abandon();
      return run();
    });
    await h.approve(1);
    expect((await h.pullRequest()).state).toBe("closed");
    expect((await h.shipment())?.stage).toBe("abandoned");
  });

  test("a pull request found closed by an attempt that fails is stored and published once", async () => {
    await publishedOnce();
    await h.forge.closePullRequest(REPO, 1);
    h.git.commit(CAP, "c2");
    h.git.failNext("exportAndPush", "push-rejected");
    await h.approve(2);
    await h.service.sync();
    expect(await openPulls()).toEqual([2]);
    const events = h.bus.published.filter((e) => e.type === "pull-request.checks-changed");
    expect(events.map((e) => e.payload)).toEqual([
      { changeId: CAP, number: 1, state: "none" },
      { changeId: CAP, number: 2, state: "none" },
    ] as never);
  });

  /** Runs `move` once the next attempt, inside the queue, has read the approval. */
  const afterApprovalRead = (move: () => Promise<unknown>) => {
    const approved = h.gates.approved.bind(h.gates);
    let reads = 0;
    h.gates.approved = async (...of) => {
      const requestId = await approved(...of);
      if (++reads === 2) await move();
      return requestId;
    };
  };

  test.each(["readable", "unreadable"])(
    "an abandon before the first shipment is stored publishes nothing (%s head)",
    async (head) => {
      afterApprovalRead(() => h.abandon());
      if (head === "unreadable") h.git.failNext("head", "git-failed");
      await h.approve(1);
      expect(h.git.pushes).toEqual([]);
      expect(h.shipForge.count("createPullRequest")).toBe(0);
      const s = await h.shipment();
      expect(s?.stage).toBe("abandoned");
      expect(s?.problem).toBeUndefined();
    },
  );

  test("a return before the first shipment is stored pushes nothing", async () => {
    afterApprovalRead(() => h.returnTo("build"));
    await h.approve(1);
    await h.service.sync();
    expect(h.git.pushes).toEqual([]);
    expect(h.shipForge.count("createPullRequest")).toBe(0);
    h.backToShip();
    await h.approve(2);
    expect(await h.shipment()).toMatchObject({ stage: "open", requestId: gateId(2) });
  });

  test("a return before a repeated attempt pushes nothing", async () => {
    h.git.failNext("exportAndPush", "push-rejected");
    await h.approve(1);
    afterApprovalRead(() => h.returnTo("build"));
    await h.service.sync();
    expect(h.git.pushes).toEqual([]);
  });

  test("a pull request merged before its update stays publishing and then lands", async () => {
    await publishedOnce();
    h.shipForge.intercept("updatePullRequest", async (run) => {
      h.forge.mergeOnForge(REPO, 1);
      return run();
    });
    await h.approve(2);
    expect((await h.shipment())?.stage).toBe("publishing");
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ stage: "merged", mergeSha: "squash-1" });
  });

  test("a pull request closed before its update stays publishing and is then replaced", async () => {
    await publishedOnce();
    h.shipForge.intercept("updatePullRequest", async (run) => {
      await h.forge.closePullRequest(REPO, 1);
      return run();
    });
    await h.approve(2);
    expect((await h.shipment())?.stage).toBe("publishing");
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ stage: "open", pull: { number: 2 } });
  });

  test.each(["the same", "a new"])(
    "a stored pull request deleted during a failing publish is replaced under %s approval",
    async (which) => {
      await publishedOnce();
      h.git.failNext("exportAndPush", "push-rejected");
      await h.approve(2);
      expect((await h.shipment())?.stage).toBe("publishing");
      await h.shipForge.deletePull(1);
      await (which === "a new" ? h.approve(3) : h.service.sync());
      const s = await h.shipment();
      expect(s).toMatchObject({ stage: "open", pull: { number: 2, state: "open" } });
      expect(s?.problem).toBeUndefined();
    },
  );

  test("a pull request deleted before its update is replaced by the next synchronisation", async () => {
    await publishedOnce();
    h.shipForge.intercept("updatePullRequest", async (run) => {
      await h.shipForge.deletePull(1);
      return run();
    });
    await h.approve(2);
    expect(await h.shipment()).toMatchObject({
      stage: "publishing",
      problem: { step: "publish", code: "not-found" },
    });
    await h.service.sync();
    const s = await h.shipment();
    expect(s).toMatchObject({ stage: "open", pull: { number: 2, state: "open" } });
    expect(s?.problem).toBeUndefined();
  });

  test("a commit made during the push needs a new gate", async () => {
    h.git.duringPush = async () => h.git.commit(CAP, "c2");
    await h.approve(1);
    expect(pushedHeads()).toEqual(["c2"]);
    expect(await h.shipment()).toMatchObject({
      stage: "publishing",
      problem: { step: "publish", code: "approval-outdated" },
    });
    expect(await openPulls()).toEqual([]);
    expect(await h.merge({ headSha: "c2" })).toMatchObject({ error: { code: "not-published" } });
    await h.approve(2);
    expect(await h.shipment()).toMatchObject({ stage: "open", approvedHead: "c2" });
  });

  test("a found pull request merged before its update lands without a second one", async () => {
    h.forge.setBranchHead(REPO, "livespec/per-ip-cap", "c1");
    const head = "livespec/per-ip-cap";
    await h.forge.createPullRequest(REPO, { title: "by hand", body: "", head, base: "main" });
    h.forge.failNext("createPullRequest", "conflict");
    h.shipForge.intercept("updatePullRequest", async (run) => {
      h.forge.mergeOnForge(REPO, 1);
      return run();
    });
    await h.approve(1);
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ stage: "merged", pull: { number: 1 } });
    expect(await openPulls()).toEqual([]);
  });

  /** Pull request 1 made by hand; `meanwhile` runs while the next attempt updates it. */
  const foundByConflict = async (meanwhile: () => Promise<unknown>, answersSha = true) => {
    const head = "livespec/per-ip-cap";
    h.forge.setBranchHead(REPO, head, "c1");
    await h.forge.createPullRequest(REPO, { title: "by hand", body: "", head, base: "main" });
    h.forge.failNext("createPullRequest", "conflict");
    h.shipForge.intercept("updatePullRequest", async (run) => {
      await meanwhile();
      h.forge.mergeOnForge(REPO, 1);
      return answersSha ? run() : mergedWithoutCommit();
    });
    await h.approve(1);
  };
  const mergedWithoutCommit = async () => {
    const { mergeSha: _sha, ...pr } = await h.pullRequest();
    return ok(pr);
  };

  test("a found pull request merged without a named merge commit lands once it is named", async () => {
    await foundByConflict(async () => {}, false);
    expect(await h.shipment()).toMatchObject({
      stage: "publishing",
      pull: { number: 1, state: "merged" },
    });
    for (let i = 0; i < 2; i++) h.shipForge.intercept("getPullRequest", mergedWithoutCommit);
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({
      stage: "publishing",
      problem: { code: "merge-commit-unknown" },
    });
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ stage: "merged", mergeSha: "squash-1" });
    expect(h.shipForge.count("createPullRequest")).toBe(1);
  });

  describe("a pull request stored as merged that is gone from the forge", () => {
    const goneAfterMerge = async () => {
      await foundByConflict(async () => {}, false);
      await h.shipForge.deletePull(1);
      await h.service.sync();
      await expectKept("not-found");
    };
    const expectKept = async (code: string) => {
      expect(await h.shipment()).toMatchObject({
        stage: "publishing",
        pull: { number: 1, headSha: "c1", state: "merged" },
        problem: { step: "publish", code },
      });
      expect(h.shipForge.count("createPullRequest")).toBe(1);
      expect(pushedHeads()).toEqual(["c1"]);
    };

    test("Merged pull request deleted on the forge", async () => {
      await goneAfterMerge();
      expect(h.logger.logs.filter((l) => l.msg === "pull request read failed")).not.toEqual([]);
      await h.approve(2);
      await expectKept("not-found");
      h.git.commit(CAP, "c2");
      await h.service.sync();
      await expectKept("approval-outdated");
      await h.approve(3);
      const s = await h.shipment();
      expect(s).toMatchObject({
        stage: "open",
        approvedHead: "c2",
        pull: { number: 2, headSha: "c2", state: "open" },
      });
      expect(s?.problem).toBeUndefined();
      expect(pushedHeads()).toEqual(["c1", "c2"]);
      expect(await openPulls()).toEqual([2]);
      expect(h.changes.recorded).toEqual([]);
    });

    test("is kept when only our export follows the approved merged head", async () => {
      await goneAfterMerge();
      await h.approve(2);
      h.git.commitExport(CAP, "export-1");
      await h.service.sync();
      await expectKept("not-found");
    });

    test("is kept under a new gate when its head was our own export", async () => {
      h.git.exports = true;
      await foundByConflict(async () => {}, false);
      expect((await h.shipment())?.pull).toMatchObject({ headSha: "export-1", state: "merged" });
      await h.shipForge.deletePull(1);
      await h.service.sync();
      await h.approve(2);
      expect(await h.shipment()).toMatchObject({
        stage: "publishing",
        pull: { number: 1 },
        problem: { code: "not-found" },
      });
      expect(pushedHeads()).toEqual(["export-1"]);
    });

    test("is kept when the second gate does not cover a later commit", async () => {
      await goneAfterMerge();
      h.git.commit(CAP, "c2");
      h.shipForge.failure = "unavailable";
      await h.approve(2);
      h.shipForge.failure = undefined;
      h.git.commit(CAP, "c3");
      await h.service.sync();
      await expectKept("approval-outdated");
    });

    test("is kept under a second gate after a lost access, until the access is back", async () => {
      await goneAfterMerge();
      h.git.commit(CAP, "c2");
      h.shipForge.isHidden = true;
      await h.approve(2);
      await expectKept("not-found");
      h.shipForge.isHidden = false;
      await h.service.sync();
      expect(await h.shipment()).toMatchObject({ stage: "open", pull: { number: 2 } });
    });

    test("is kept under a second gate when its read fails otherwise", async () => {
      await goneAfterMerge();
      h.git.commit(CAP, "c2");
      h.shipForge.intercept("getPullRequest", async () =>
        err(domainError("unavailable", "arranged")),
      );
      await h.approve(2);
      await expectKept("unavailable");
    });

    test("is kept with the code of a failed coverage read", async () => {
      await goneAfterMerge();
      h.git.commit(CAP, "c2");
      h.git.failNext("hasOtherCommits", "git-failed");
      await h.approve(2);
      await expectKept("git-failed");
    });

    test("is kept under a second gate whose branch head could not be read", async () => {
      await goneAfterMerge();
      h.git.commit(CAP, "c2");
      h.git.failNext("head", "git-failed");
      await h.approve(2);
      await expectKept("git-failed");
      await h.service.sync();
      await expectKept("approval-outdated");
    });

    test("does not hold back an abandon", async () => {
      await goneAfterMerge();
      expect(await h.abandon()).toBe("done");
      await h.runEffects();
      expect((await h.shipment())?.stage).toBe("abandoned");
      expect(await h.openEffects()).toEqual([]);
    });
  });

  test("a searched pull request without a named merge commit is stored and lands once it is named", async () => {
    await mergedBeforeStored();
    for (let i = 0; i < 2; i++) h.shipForge.intercept("getPullRequest", mergedWithoutCommit);
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({
      stage: "publishing",
      pull: { number: 1, state: "merged" },
    });
    expect(h.changes.recorded).toEqual([]);
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ stage: "merged", mergeSha: "squash-1" });
    expect(h.shipForge.count("searchItems")).toBe(1);
    expect(h.shipForge.count("createPullRequest")).toBe(1);
    expect(pushedHeads()).toEqual(["c1"]);
  });

  test("a return while a found pull request is merged keeps its number", async () => {
    await foundByConflict(() => h.returnTo("build"));
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      pull: { number: 1 },
      problem: { code: "not-in-ship-phase" },
    });
  });

  test("a return while a found pull request is merged without a named commit keeps its number", async () => {
    await foundByConflict(() => h.returnTo("build"), false);
    expect(await h.shipment()).toMatchObject({ stage: "publishing", pull: { number: 1 } });
  });

  test("an abandon while a found pull request is merged stays abandoned", async () => {
    await foundByConflict(() => h.abandon());
    expect((await h.shipment())?.stage).toBe("abandoned");
  });

  test("a found pull request gets our title and body", async () => {
    h.forge.setBranchHead(REPO, "livespec/per-ip-cap", "c1");
    const head = "livespec/per-ip-cap";
    const byHand = { title: "Fixes #12", body: "Closes #12", head, base: "main" };
    await h.forge.createPullRequest(REPO, byHand);
    h.forge.failNext("createPullRequest", "conflict");
    await h.approve(1);
    const pr = await h.pullRequest();
    expect(pr.title).toBe("per-ip-cap: Cap requests per IP");
    expect(pr.body).toContain("Cap requests per IP");
    expect(pr.body).not.toContain("Closes");
    expect(await h.shipment()).toMatchObject({ stage: "open", pull: { number: 1 } });
  });

  test("a close that fails after an abandon is logged with its code", async () => {
    h.shipForge.intercept("createPullRequest", async (run) => {
      await h.abandon();
      return run();
    });
    h.forge.failNext("closePullRequest", "unavailable");
    await h.approve(1);
    expect(h.logger.logs.filter((l) => l.level === "warn").map((l) => l.fields)).toContainEqual({
      changeId: CAP,
      number: 1,
      code: "unavailable",
    });
  });

  test("Return while the pull request is created", async () => {
    h.shipForge.intercept("createPullRequest", async (run) => {
      await h.returnTo("build");
      return run();
    });
    await h.approve(1);
    expect(await h.shipment()).toMatchObject({ stage: "open", pull: { number: 1 } });
  });

  test("an abandon before the push of a new approval stops the attempt", async () => {
    await publishedOnce();
    h.git.commit(CAP, "c2");
    h.forge.mergeOnForge(REPO, 1);
    h.shipForge.intercept("getPullRequest", async (run) => {
      await h.abandon();
      return run();
    });
    await h.approve(2);
    expect((await h.shipment())?.stage).toBe("abandoned");
    expect(pushedHeads()).toEqual(["c1"]);
  });

  test("a refused forge answer leaves only its code in the problem", async () => {
    h.shipForge.intercept("createPullRequest", async () =>
      err(domainError("invalid", "body text of the forge")),
    );
    await h.approve(1);
    expect((await h.shipment())?.problem).toEqual({
      step: "publish",
      code: "invalid",
      message: "the change could not be published (invalid)",
    });
  });
});
