import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { domainError, err, ok } from "@livespec/contracts";
import {
  CAP,
  GREEN,
  REPO,
  codeOf,
  gateId,
  pullIn,
  setupShipping,
  type Harness,
} from "./test-support.ts";

const BRANCH = "livespec/per-ip-cap";
const POLL = 300_000;

let h: Harness;
beforeEach(async () => {
  h = await setupShipping();
  await h.approve(1);
  h.setChecks(GREEN);
});
afterEach(() => h.dispose());

const pushedHeads = () => h.git.pushes.map((p) => p.head);
const syncLater = async (service = h.service) => {
  h.clock.advance(POLL);
  await service.sync();
};
/** The forge names the last commit of the branch as the head of a merged pull request. */
const forgeNames = (sha: string) => {
  h.shipForge.nameMergedHead = () => sha;
};
const mergeAtC1 = () => h.forge.mergeOnForge(REPO, 1);

/** `c2` is open as pull request 2 under its own approval; nothing was recorded or removed. */
async function expectOwnPull(request = 2) {
  const s = await h.shipment();
  expect(s).toMatchObject({
    stage: "open",
    requestId: gateId(request),
    approvedHead: "c2",
    pull: { number: 2, headSha: "c2", state: "open" },
  });
  expect(s?.problem).toBeUndefined();
  await h.runEffects();
  expect(h.changes.recorded).toEqual([]);
  expect(h.git.removals).toEqual([]);
  expect(h.shipForge.count("deleteBranch")).toBe(0);
}

/**
 * No head we know is in the merge, so gate `used` publishes nothing any more; the next one publishes
 * `c2`.
 */
async function expectNeedsNewGate(used = 2) {
  await syncLater();
  await syncLater();
  const s = await h.shipment();
  expect(s).toMatchObject({
    stage: "unrecorded",
    requestId: gateId(used),
    pull: { number: 1, state: "merged" },
    problem: { step: "record", code: "head-moved" },
  });
  expect(s?.approvedHead).toBeUndefined();
  expect(h.shipForge.count("createPullRequest")).toBe(1);
  await h.approve(used + 1);
  await expectOwnPull(used + 1);
}

describe("Merged on the forge during a push", () => {
  /** The forge merges `c1` while the push of `c2` runs, and names `c2` from then on. */
  const mergeDuringPush = () => {
    h.git.commit(CAP, "c2");
    forgeNames("c2");
    h.git.duringPush = async () => void mergeAtC1();
  };

  test("Merged on the forge during a push", async () => {
    mergeDuringPush();
    await h.approve(2);
    await h.service.sync();
    await expectOwnPull();
  });

  test.each(["updatePullRequest", "createPullRequest"] as const)(
    "the application stops at %s",
    async (op) => {
      mergeDuringPush();
      h.shipForge.intercept(op, async () => {
        throw new Error("stopped");
      });
      await h.approve(2).catch(() => {});
      await h.service.sync();
      await h.restart().sync();
      await expectOwnPull();
    },
  );

  test("the application stops before it stored anything after the push", async () => {
    h.git.commit(CAP, "c2");
    h.git.mergedHeadOf = async () => "c1";
    h.git.failNext("exportAndPush", "push-rejected");
    await h.approve(2);
    h.forge.setBranchHead(REPO, BRANCH, "c2");
    h.git.failNext("exportAndPush", "push-rejected");
    await h.restart().sync();
    expect(await h.shipment()).toMatchObject({ stage: "publishing", pull: { headSha: "c2" } });
    mergeAtC1();
    await h.restart().sync();
    await expectNeedsNewGate();
  });

  test("the pull request is stored open at c1 under the approval of c1", async () => {
    h.git.commit(CAP, "c2");
    mergeAtC1();
    forgeNames("c2");
    h.gates.approve(CAP, gateId(2));
    await syncLater();
    await expectOwnPull();
  });

  /** The update answers pull request 1 as open at `answered`, and the merge at `c1` ends after it. */
  const storedOpenAt = async (answered: string) => {
    h.git.commit(CAP, "c2");
    h.git.mergedHeadOf = async () => "c1";
    h.shipForge.intercept("updatePullRequest", async (run) => {
      await run();
      return ok({ ...(await h.pullRequest()), headSha: answered });
    });
    await h.approve(2);
    expect(await h.shipment()).toMatchObject({
      stage: "open",
      requestId: gateId(2),
      approvedHead: "c2",
      pull: { number: 1, headSha: answered },
    });
    mergeAtC1();
  };

  test("stored open at c2 under the approval of c2, and named c2", async () => {
    await storedOpenAt("c2");
    forgeNames("c2");
    await expectNeedsNewGate();
  });

  test.each([
    ["c1", "c2"],
    ["c1", "c1"],
  ])("stored open at %s under the approval of c2, and named %s", async (answered, named) => {
    await storedOpenAt(answered);
    forgeNames(named);
    await syncLater();
    expect(h.changes.recorded).toEqual([]);
    await syncLater();
    await expectOwnPull();
  });

  test("a failed check of what the approval covers is a failed read", async () => {
    await storedOpenAt("c1");
    forgeNames("c1");
    const before = await h.shipment();
    const holdsWork = h.git.holdsWork.bind(h.git);
    let checks = 0;
    h.git.holdsWork = async (...of) => {
      if (++checks === 3) h.git.failNext("holdsWork", "git-failed");
      return holdsWork(...of);
    };
    await syncLater();
    expect(checks).toBe(3);
    expect(await h.shipment()).toEqual(before);
    await syncLater();
    await syncLater();
    await expectOwnPull();
  });

  test("the watcher reads the merge before the attempt is repeated", async () => {
    h.git.commit(CAP, "c2");
    h.git.failNext("exportAndPush", "push-rejected");
    await h.approve(2);
    h.git.failNext("exportAndPush", "push-rejected");
    h.shipForge.intercept("getPullRequest", (run) => run());
    h.shipForge.intercept("getPullRequest", async (run) => {
      mergeAtC1();
      forgeNames("c2");
      return run();
    });
    await syncLater();
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      pull: { headSha: "c1" },
      problem: { code: "head-moved" },
    });
    await h.service.sync();
    await expectOwnPull();
  });

  test("the answer to our merge request is lost", async () => {
    h.shipForge.intercept("squashMerge", async (run) => {
      await run();
      h.git.commit(CAP, "c2");
      forgeNames("c2");
      return err(domainError("unavailable", "timeout"));
    });
    await h.merge();
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      pull: { headSha: "c1" },
      problem: { code: "head-moved" },
    });
    await h.approve(2);
    await expectOwnPull();
  });

  test("the merge command meets the merge", async () => {
    h.git.commit(CAP, "c2");
    mergeAtC1();
    forgeNames("c2");
    await h.merge({ headSha: "c2" });
    expect(await h.shipment()).toMatchObject({ stage: "unrecorded", pull: { headSha: "c1" } });
    expect(h.changes.recorded).toEqual([]);
  });
});

describe("a pull request found for the branch and merged before its update", () => {
  /** Nothing is stored; pull request 1 was opened at `c1`, `c2` is approved and pushed. */
  const foundAtUpdate = async (named: string) => {
    await h.dispose();
    h = await setupShipping();
    h.forge.setBranchHead(REPO, BRANCH, "c1");
    const pr = { title: "by hand", body: "", head: BRANCH, base: "main" };
    await h.forge.createPullRequest(REPO, pr);
    h.git.commit(CAP, "c2");
    h.git.mergedHeadOf = async () => "c1";
    h.forge.failNext("createPullRequest", "conflict");
    h.shipForge.intercept("updatePullRequest", async (run) => {
      mergeAtC1();
      forgeNames(named);
      return run();
    });
  };

  test("does not take over later commits", async () => {
    await foundAtUpdate("c2");
    await h.approve(1);
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      pull: { number: 1 },
      problem: { code: "head-moved" },
    });
    await expectNeedsNewGate(1);
  });

  test("is not stored when the check fails, and is found and checked again", async () => {
    await foundAtUpdate("c2");
    h.git.failNext("holdsWork", "unauthorized");
    await h.approve(1);
    const s = await h.shipment();
    expect(s).toMatchObject({
      stage: "publishing",
      problem: { step: "publish", code: "unauthorized" },
    });
    expect(s?.pull).toBeUndefined();
    await h.service.sync();
    await expectOwnPull(1);
  });
});

describe("the head of a merged pull request", () => {
  test("that the clone does not know is kept", async () => {
    mergeAtC1();
    forgeNames("foreign");
    await syncLater();
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      pull: { headSha: "foreign" },
      problem: { code: "head-moved" },
    });
  });

  test("that is our own export leaves nothing of its approval to publish", async () => {
    await h.dispose();
    h = await setupShipping();
    h.git.exports = true;
    await h.approve(1);
    h.changes.issues.set(CAP, [{ code: "invalid-docs", message: "text" }]);
    mergeAtC1();
    for (let i = 0; i < 3; i++) await syncLater();
    const s = await h.shipment();
    expect(s).toMatchObject({
      stage: "unrecorded",
      pull: { number: 1, headSha: "export-1" },
      problem: { code: "phase-incomplete" },
    });
    expect(s?.approvedHead).toBeUndefined();
  });

  test("that someone pushed on top of ours, which the clone knows, publishes nothing again", async () => {
    h.git.holdsWork = async (_id, mergeSha, head) =>
      ok(head === "foreign" ? mergeSha === "squash-1" : head === mergeSha);
    h.forge.setBranchHead(REPO, BRANCH, "foreign");
    mergeAtC1();
    for (let i = 0; i < 3; i++) await syncLater();
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      pull: { number: 1, headSha: "foreign" },
    });
    expect(pushedHeads()).toEqual(["c1"]);
  });

  test("that someone pushed on top of ours before a repeated attempt publishes nothing again", async () => {
    h.git.commit(CAP, "c2");
    h.forge.failNext("updatePullRequest", "unavailable");
    await h.approve(2);
    expect((await h.shipment())?.stage).toBe("publishing");
    const order = ["c1", "c2", "foreign"];
    h.git.holdsWork = async (_id, mergeSha, head) =>
      mergeSha === "squash-1"
        ? ok(head === "foreign" || head === mergeSha)
        : ok(order.indexOf(head) <= order.indexOf(mergeSha));
    h.forge.setBranchHead(REPO, BRANCH, "foreign");
    mergeAtC1();
    for (let i = 0; i < 3; i++) await syncLater();
    const s = await h.shipment();
    expect(s).toMatchObject({
      stage: "unrecorded",
      pull: { number: 1, headSha: "foreign" },
      problem: { code: "head-moved" },
    });
    expect(s?.approvedHead).toBeUndefined();
    expect(pushedHeads()).toEqual(["c1", "c2"]);
  });

  test("that someone pushed and we read before the merge publishes nothing again", async () => {
    h.forge.setBranchHead(REPO, BRANCH, "foreign");
    await syncLater();
    expect(pullIn(await h.shipment()).headSha).toBe("foreign");
    mergeAtC1();
    for (let i = 0; i < 3; i++) await syncLater();
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      pull: { number: 1, headSha: "foreign" },
      problem: { code: "head-moved" },
    });
    expect(pushedHeads()).toEqual(["c1"]);
  });

  test("is none of ours when the merge holds neither the named nor the stored one", async () => {
    mergeAtC1();
    h.git.foreignMerges.add("squash-1");
    await syncLater();
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      mergeSha: "squash-1",
      problem: { step: "record", code: "head-moved" },
    });
    expect(h.changes.recorded).toEqual([]);
    await h.approve(2);
    expect(await h.shipment()).toMatchObject({
      stage: "open",
      pull: { number: 2, headSha: "c1" },
    });
  });

  test.each([1, 2, 3])("is not taken over when check %d fails", async (failing) => {
    h.git.commit(CAP, "c2");
    mergeAtC1();
    forgeNames("c2");
    const before = await h.shipment();
    const holdsWork = h.git.holdsWork.bind(h.git);
    let checks = 0;
    h.git.holdsWork = async (...of) => {
      if (++checks === failing) h.git.failNext("holdsWork", "git-failed");
      return holdsWork(...of);
    };
    await syncLater();
    expect(await h.shipment()).toEqual(before);
    expect(h.logger.logs.at(-1)?.fields).toEqual({ changeId: CAP, code: "git-failed" });
    await syncLater();
    expect(await h.shipment()).toMatchObject({ stage: "unrecorded", pull: { headSha: "c1" } });
  });

  test("is not checked again once it is stored", async () => {
    h.changes.issues.set(CAP, [{ code: "invalid-docs", message: "text" }]);
    mergeAtC1();
    await syncLater();
    expect(await h.shipment()).toMatchObject({ stage: "unrecorded", pull: { headSha: "c1" } });
    const checks = h.git.workChecks.length;
    expect(h.git.workChecks).toContainEqual({ mergeSha: "squash-1", head: "c1" });
    await syncLater();
    expect(h.git.workChecks).toHaveLength(checks);
  });

  test("of a merge the application sent is not checked", async () => {
    expect(codeOf(await h.merge())).toBe("ok");
    expect((await h.shipment())?.stage).toBe("merged");
    expect(h.git.workChecks).toEqual([]);
  });
});

describe("Merge that git cannot repeat", () => {
  /** The merge holds neither the head the forge names nor the one stored before. */
  const mergeUnrepeatably = () => {
    mergeAtC1();
    h.git.foreignMerges.add("squash-1");
  };

  /** Synchronisations and a restart publish nothing; `pushed` are the heads pushed until now. */
  const expectNothingPublished = async (pushed: readonly string[]) => {
    for (let i = 0; i < 3; i++) await syncLater();
    const restarted = h.restart();
    for (let i = 0; i < 3; i++) await syncLater(restarted);
    const s = await h.shipment();
    expect(s).toMatchObject({
      stage: "unrecorded",
      mergeSha: "squash-1",
      pull: { number: 1, state: "merged" },
      problem: { step: "record", code: "head-moved" },
    });
    expect(s?.approvedHead).toBeUndefined();
    expect(pushedHeads()).toEqual([...pushed]);
    expect(h.shipForge.count("createPullRequest")).toBe(1);
    expect(h.changes.recorded).toEqual([]);
    await h.runEffects();
    expect(h.git.removals).toEqual([]);
  };

  /** Only the approval of gate `n` publishes the branch head `head`. */
  const expectPublishedBy = async (n: number, head: string) => {
    await h.approve(n);
    expect(await h.shipment()).toMatchObject({
      stage: "open",
      requestId: gateId(n),
      pull: { number: 2, headSha: head },
    });
  };

  test("Merge that git cannot repeat", async () => {
    mergeUnrepeatably();
    await expectNothingPublished(["c1"]);
    await expectPublishedBy(2, "c1");
  });

  test("a later commit is not published either", async () => {
    mergeUnrepeatably();
    await syncLater();
    h.git.commit(CAP, "c2");
    await expectNothingPublished(["c1"]);
    await expectPublishedBy(2, "c2");
  });

  test("met by the attempt of an approval that was waiting to be published", async () => {
    h.git.commit(CAP, "c2");
    mergeUnrepeatably();
    await h.approve(2);
    await expectNothingPublished(["c1"]);
    await expectPublishedBy(3, "c2");
  });

  test("met by the repeated attempt that had pushed the merged head", async () => {
    h.git.commit(CAP, "c2");
    h.forge.failNext("updatePullRequest", "unavailable");
    await h.approve(2);
    expect((await h.shipment())?.stage).toBe("publishing");
    mergeUnrepeatably();
    await expectNothingPublished(["c1", "c2"]);
    await expectPublishedBy(3, "c2");
  });

  test("met by the watcher before the attempt is repeated", async () => {
    h.git.commit(CAP, "c2");
    h.git.failNext("exportAndPush", "push-rejected");
    await h.approve(2);
    h.git.failNext("exportAndPush", "push-rejected");
    h.shipForge.intercept("getPullRequest", (run) => run());
    h.shipForge.intercept("getPullRequest", async (run) => {
      mergeUnrepeatably();
      return run();
    });
    await expectNothingPublished(["c1"]);
    await expectPublishedBy(3, "c2");
  });

  test("met by a lost answer while a newer approval waits", async () => {
    h.shipForge.intercept("squashMerge", async (run) => {
      await run();
      h.git.foreignMerges.add("squash-1");
      return err(domainError("unavailable", "timeout"));
    });
    h.shipForge.intercept("getPullRequest", (run) => run());
    h.shipForge.intercept("getPullRequest", async () => err(domainError("unavailable", "timeout")));
    await h.merge();
    expect((await h.shipment())?.stage).toBe("merging");
    h.git.commit(CAP, "c2");
    await h.approve(2);
    expect(await h.shipment()).toMatchObject({ stage: "merging", approvalWaiting: true });
    await expectNothingPublished(["c1"]);
    await expectPublishedBy(3, "c2");
  });

  test("met when the merge commit arrives late", async () => {
    h.git.unknownMerges.add("squash-1");
    h.git.commit(CAP, "c2");
    mergeUnrepeatably();
    await syncLater();
    expect(await h.shipment()).toMatchObject({ problem: { code: "merge-commit-missing" } });
    await h.approve(2);
    h.git.unknownMerges.clear();
    await expectNothingPublished(["c1"]);
    await expectPublishedBy(3, "c2");
  });

  test("a fast-forward at the stored head leaves the later approval to publish", async () => {
    h.git.commit(CAP, "c2");
    h.shipForge.intercept("getPullRequest", async () => {
      mergeAtC1();
      return ok({ ...(await h.pullRequest()), headSha: "c2", mergeSha: "c1" });
    });
    h.gates.approve(CAP, gateId(2));
    await h.service.sync();
    await expectOwnPull();
  });
});

describe("a merge commit that the clone does not know", () => {
  const unknownMerge = async () => {
    mergeAtC1();
    h.git.unknownMerges.add("squash-1");
    h.git.missing.add("squash-1");
    await syncLater();
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      mergeSha: "squash-1",
      problem: { step: "record", code: "merge-commit-missing" },
    });
  };
  const arrive = () => {
    h.git.unknownMerges.clear();
    h.git.missing.clear();
  };

  test("names the way out, unlike one that an updated clone lacks", async () => {
    await unknownMerge();
    const unseen = (await h.shipment())?.problem?.message;
    expect(unseen).toContain("looks for it again");
    expect(unseen).toContain("abandon the change");
    h.git.unknownMerges.clear();
    await h.service.sync();
    const lacking = await h.shipment();
    expect(lacking).toMatchObject({
      stage: "unrecorded",
      pull: { headSha: "c1" },
      problem: {
        code: "merge-commit-missing",
        message: "the integration branch does not contain the merge commit",
      },
    });
  });

  test("that arrived while the main clone is dirty is not looked for any more", async () => {
    await unknownMerge();
    arrive();
    h.git.failNext("updateMain", "dirty");
    await h.service.sync();
    const s = await h.shipment();
    expect(s).toMatchObject({
      stage: "unrecorded",
      pull: { headSha: "c1" },
      problem: { code: "merge-commit-missing" },
    });
    expect(s?.problem?.message).not.toContain("looks for it again");
    await h.service.sync();
    expect((await h.shipment())?.stage).toBe("merged");
  });

  test("is recorded once it arrives with the work of the branch", async () => {
    await unknownMerge();
    const before = await h.shipment();
    await h.service.sync();
    expect(await h.shipment()).toEqual(before);
    arrive();
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ stage: "merged", pull: { headSha: "c1" } });
  });

  test("is not recorded when it arrives without that work", async () => {
    h.git.commit(CAP, "c2");
    forgeNames("c2");
    await unknownMerge();
    arrive();
    await h.service.sync();
    expect((await h.shipment())?.stage).toBe("unrecorded");
    expect(h.changes.recorded).toEqual([]);
    await h.approve(2);
    await expectOwnPull();
  });

  /** Nothing is published in place of the unseen merge, whatever is approved. */
  const expectWaiting = async () => {
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      requestId: gateId(2),
      pull: { number: 1 },
      problem: { code: "merge-commit-missing" },
    });
    expect(pushedHeads()).toEqual(["c1"]);
    expect(h.shipForge.count("createPullRequest")).toBe(1);
  };

  test("holds back a new approval, which lands with it", async () => {
    await unknownMerge();
    await h.approve(2);
    await h.service.sync();
    await expectWaiting();
    arrive();
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ stage: "merged", pull: { number: 1 } });
  });

  test("holds back a new approval of later commits, published once it arrives", async () => {
    await unknownMerge();
    h.git.commit(CAP, "c2");
    await h.approve(2);
    await h.service.sync();
    await expectWaiting();
    arrive();
    await h.service.sync();
    await expectOwnPull();
  });

  test("holds back an approval whose branch head could not be read", async () => {
    await unknownMerge();
    h.git.commit(CAP, "c2");
    h.git.failNext("head", "git-failed");
    await h.approve(2);
    await h.service.sync();
    await expectWaiting();
    arrive();
    await h.service.sync();
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      problem: { code: "head-moved" },
    });
    expect(pushedHeads()).toEqual(["c1"]);
    await h.approve(3);
    await expectOwnPull(3);
  });

  test("stays unseen while the branch head cannot be read", async () => {
    await unknownMerge();
    const before = await h.shipment();
    arrive();
    const head = h.git.head.bind(h.git);
    let reads = 0;
    h.git.head = async (id) => {
      if (++reads === 1) h.git.failNext("head", "git-failed");
      return head(id);
    };
    await h.service.sync();
    expect(await h.shipment()).toEqual(before);
    await h.service.sync();
    expect((await h.shipment())?.stage).toBe("merged");
  });

  test("a merge by fast-forward that was removed from the branch is not unseen", async () => {
    h.shipForge.intercept("getPullRequest", async () => {
      mergeAtC1();
      return ok({ ...(await h.pullRequest()), mergeSha: "c1" });
    });
    h.git.missing.add("c1");
    await syncLater();
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      mergeSha: "c1",
      problem: { code: "merge-commit-missing" },
    });
    h.git.commit(CAP, "c2");
    const readAgain = async () => ok({ ...(await h.pullRequest()), mergeSha: "c1" });
    h.shipForge.intercept("getPullRequest", readAgain);
    await h.approve(2);
    await expectOwnPull();
  });

  test("that arrives between two checks does not vouch for the named head", async () => {
    h.git.commit(CAP, "c2");
    mergeAtC1();
    forgeNames("c2");
    h.git.unknownMerges.add("squash-1");
    const holdsWork = h.git.holdsWork.bind(h.git);
    h.git.holdsWork = async (...of) => {
      const held = await holdsWork(...of);
      arrive();
      return held;
    };
    await syncLater();
    expect(await h.shipment()).toMatchObject({ problem: { code: "merge-commit-missing" } });
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      problem: { code: "head-moved" },
    });
    expect(h.changes.recorded).toEqual([]);
    await h.approve(2);
    await expectOwnPull();
  });
});
