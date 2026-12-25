import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { domainError, err, ok } from "@livespec/contracts";
import {
  CAP,
  GREEN,
  OTHER,
  P1,
  REPO,
  codeOf,
  gateId,
  must,
  pullIn,
  setupShipping,
  type Harness,
} from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupShipping();
});
afterEach(() => h.dispose());

const reads = () => h.shipForge.count("getPullRequest");
const readsAfter = async (ms: number) => {
  const before = reads();
  h.clock.advance(ms);
  await h.service.sync();
  return reads() - before;
};

test("Approval missed before a stop", async () => {
  h.gates.approve(CAP, gateId(1));
  await h.restart().sync();
  expect(await h.shipment()).toMatchObject({ stage: "open", pull: { number: 1 } });
});

test("Polling slows down when checks are settled", async () => {
  await h.approve(1);
  h.setChecks([{ name: "ci-ok", state: "pending" }]);
  expect(await readsAfter(0)).toBe(1);
  expect(await readsAfter(29_999)).toBe(0);
  h.setChecks(GREEN);
  expect(await readsAfter(1)).toBe(1);
  expect(await readsAfter(299_999)).toBe(0);
  expect(await readsAfter(1)).toBe(1);
});

const changedEvents = () => h.bus.published.filter((e) => e.type === "shipment.changed");

test("Project without CI", async () => {
  await h.approve(1);
  await h.service.sync();
  const before = changedEvents().length;
  expect(await readsAfter(120_000)).toBe(1);
  expect(await readsAfter(300_000)).toBe(1);
  const published = changedEvents().slice(before);
  expect(published.map((e) => e.payload)).toEqual([
    { changeId: CAP, version: (await h.shipment())!.version },
  ]);
  expect((await h.service.signals(P1)).get(CAP)).toEqual([
    { code: "external-wait", detail: "PR #1 has no checks" },
  ]);
});

test("a failed read announces an answer changed by time, once", async () => {
  await h.approve(1);
  await h.service.sync();
  const before = changedEvents().length;
  h.forge.failNext("getPullRequest", "unavailable");
  await readsAfter(120_000);
  expect(changedEvents()).toHaveLength(before + 1);
  await readsAfter(300_000);
  expect(changedEvents()).toHaveLength(before + 1);
});

test("a first read that failed still counts the answer the board was given", async () => {
  await h.approve(1);
  const before = changedEvents().length;
  h.forge.failNext("getPullRequest", "unavailable");
  await h.service.sync();
  await readsAfter(300_000);
  expect(changedEvents()).toHaveLength(before + 1);
});

test("an answer changed by the checks is announced by their event alone", async () => {
  await h.approve(1);
  h.setChecks([{ name: "ci-ok", state: "pending" }]);
  await h.service.sync();
  const before = changedEvents().length;
  h.setChecks(GREEN);
  await readsAfter(30_000);
  expect(changedEvents()).toHaveLength(before);
});

test("a failed read waits for the slow turn", async () => {
  await h.approve(1);
  h.forge.failNext("getPullRequest", "rate-limited");
  expect(await readsAfter(0)).toBe(1);
  expect(await readsAfter(299_999)).toBe(0);
  expect(await readsAfter(1)).toBe(1);
});

test("a new publish is read at once, whatever the last turn said", async () => {
  await h.approve(1);
  h.setChecks(GREEN);
  await h.service.sync();
  h.git.commit(CAP, "c2");
  await h.approve(2);
  expect(await readsAfter(0)).toBe(1);
});

test("a retried publish that pushes a new head is read at once, not at the old turn", async () => {
  await h.approve(1);
  h.setChecks(GREEN);
  h.git.commit(CAP, "c2");
  h.git.failNext("exportAndPush", "push-rejected");
  await h.approve(2);
  h.git.failNext("exportAndPush", "push-rejected");
  await h.service.sync();
  expect((await h.shipment())?.stage).toBe("publishing");
  h.setChecks([{ name: "ci-ok", state: "pending" }]);
  h.clock.advance(30_000);
  await h.service.sync();
  expect(await h.shipment()).toMatchObject({
    stage: "open",
    pull: { headSha: "c2", checks: [{ name: "ci-ok", state: "pending" }] },
  });
});

test("a reopened pull request is read at once, not at the turn of the closed one", async () => {
  await h.approve(1);
  h.git.commit(CAP, "c2");
  await h.approve(2);
  must(await h.forge.closePullRequest(REPO, 1));
  h.git.failNext("exportAndPush", "push-rejected");
  await h.approve(3);
  h.git.failNext("exportAndPush", "push-rejected");
  await h.service.sync();
  expect(await h.shipment()).toMatchObject({ stage: "publishing", pull: { state: "closed" } });
  h.shipForge.intercept("getPullRequest", async () =>
    ok({ ...(await h.pullRequest()), state: "open" }),
  );
  h.shipForge.intercept("getPullRequest", async () =>
    ok({ ...(await h.pullRequest()), state: "open" }),
  );
  h.git.failNext("exportAndPush", "push-rejected");
  expect(await readsAfter(0)).toBe(2);
  expect(await h.shipment()).toMatchObject({ stage: "publishing", pull: { state: "open" } });
});

test("Stop during the merge", async () => {
  await h.approve(1);
  h.setChecks(GREEN);
  h.shipForge.intercept("squashMerge", async () => {
    throw new Error("stopped");
  });
  await expect(h.merge()).rejects.toThrow("stopped");
  expect((await h.shipment())?.stage).toBe("merging");
  await h.restart().sync();
  expect((await h.shipment())?.stage).toBe("open");
  expect(h.shipForge.count("squashMerge")).toBe(1);
});

/** Pull request 1 of `CAP`, whose merge request and the read after it got no answer. */
const mergeWithUnknownOutcome = async () => {
  await h.approve(1);
  h.setChecks(GREEN);
  h.shipForge.intercept("squashMerge", async () => {
    h.forge.failNext("getPullRequest", "unavailable");
    return err(domainError("unavailable", "timeout"));
  });
  expect(codeOf(await h.merge())).toBe("forge-unavailable");
  expect((await h.shipment())?.stage).toBe("merging");
};

describe("Pull request deleted on the forge", () => {
  const deletedDuringMerge = async () => {
    await mergeWithUnknownOutcome();
    await h.shipForge.deletePull(1);
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({
      stage: "open",
      pull: { number: 1, headSha: "c1", state: "closed" },
    });
  };

  test("Pull request deleted on the forge", async () => {
    await deletedDuringMerge();
    await h.approve(2);
    expect(await h.shipment()).toMatchObject({ stage: "open", pull: { number: 2, state: "open" } });
    h.setChecks(GREEN, 2);
    expect(must(await h.merge()).stage).toBe("merged");
  });

  test("a merge lost with its pull request shows it closed until another gate is approved", async () => {
    await h.approve(1);
    h.setChecks(GREEN);
    h.shipForge.intercept("squashMerge", async () => {
      h.forge.mergeOnForge(REPO, 1);
      h.forge.failNext("getPullRequest", "unavailable");
      return err(domainError("unavailable", "timeout"));
    });
    expect(codeOf(await h.merge())).toBe("forge-unavailable");
    await h.shipForge.deletePull(1);
    await h.service.sync();
    await readsAfter(300_000);
    expect(await h.shipment()).toMatchObject({
      stage: "open",
      pull: { number: 1, headSha: "c1", state: "closed" },
    });
    expect(h.changes.recorded).toEqual([]);
    expect(h.shipForge.count("createPullRequest")).toBe(1);
    await h.approve(2);
    expect(await h.shipment()).toMatchObject({ stage: "open", pull: { number: 2, state: "open" } });
    expect(h.changes.recorded).toEqual([]);
  });

  test("the change can be abandoned and its clean-up ends", async () => {
    await deletedDuringMerge();
    expect(await h.abandon()).toBe("done");
    await h.runEffects();
    expect(await h.openEffects()).toEqual([]);
  });

  test("another change can merge", async () => {
    await mergeWithUnknownOutcome();
    h.addChange(OTHER, "other", "Other", "o1");
    await h.approve(2, OTHER);
    h.setChecks(GREEN, pullIn(await h.shipment(OTHER)).number);
    const mergeOther = () => h.merge({ changeId: OTHER, headSha: "o1" });
    expect(codeOf(await mergeOther())).toBe("other-merge-in-progress");
    await h.shipForge.deletePull(1);
    await h.service.sync();
    expect(must(await mergeOther()).stage).toBe("merged");
  });

  test("an open shipment is stored as closed and published once", async () => {
    await h.approve(1);
    h.setChecks(GREEN);
    await h.service.sync();
    const checksChanged = () =>
      h.bus.published.filter((e) => e.type === "pull-request.checks-changed").length;
    const before = checksChanged();
    await h.shipForge.deletePull(1);
    await readsAfter(300_000);
    await readsAfter(300_000);
    expect(await h.shipment()).toMatchObject({
      stage: "open",
      pull: { number: 1, headSha: "c1", state: "closed", checks: GREEN },
    });
    expect(checksChanged()).toBe(before + 1);
  });

  test("one stored as closed is read again without listing the open items", async () => {
    await h.approve(1);
    await h.shipForge.deletePull(1);
    await h.service.sync();
    expect((await h.shipment())?.pull?.state).toBe("closed");
    const listed = h.shipForge.count("listOpenItems");
    expect(await readsAfter(300_000)).toBe(1);
    expect(h.shipForge.count("listOpenItems")).toBe(listed);
    expect(failedReads()).toEqual([]);
  });

  test("a closed one with pending checks is read at the slow turn", async () => {
    await h.approve(1);
    h.setChecks([{ name: "ci-ok", state: "pending" }]);
    await h.service.sync();
    await h.shipForge.deletePull(1);
    await readsAfter(30_000);
    expect((await h.shipment())?.pull).toMatchObject({
      state: "closed",
      checks: [{ name: "ci-ok", state: "pending" }],
    });
    expect(await readsAfter(299_999)).toBe(0);
    expect(await readsAfter(1)).toBe(1);
  });

  test("a publishing shipment that returned is stored as closed", async () => {
    await h.approve(1);
    h.git.commit(CAP, "c2");
    h.git.failNext("exportAndPush", "push-rejected");
    await h.approve(2);
    await h.returnTo("build");
    await h.shipForge.deletePull(1);
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ stage: "publishing", pull: { state: "closed" } });
  });
});

const failedReads = () =>
  h.logger.logs.filter((l) => l.msg === "pull request read failed").map((l) => l.fields);

test("Repository no longer visible", async () => {
  await mergeWithUnknownOutcome();
  const before = await h.shipment();
  h.shipForge.isHidden = true;
  await h.service.sync();
  expect(before?.stage).toBe("merging");
  expect(await h.shipment()).toEqual(before);
  expect(h.shipForge.count("listOpenItems")).toBe(1);
  h.shipForge.isHidden = false;
  h.forge.mergeOnForge(REPO, 1);
  await h.service.sync();
  expect((await h.shipment())?.stage).toBe("merged");
});

test("a deleted pull request whose repository cannot be listed is a failed read with that code", async () => {
  await mergeWithUnknownOutcome();
  const before = await h.shipment();
  await h.shipForge.deletePull(1);
  h.forge.failNext("listOpenItems", "rate-limited");
  await h.service.sync();
  expect(await h.shipment()).toEqual(before);
  expect(failedReads().at(-1)).toEqual({ changeId: CAP, code: "rate-limited" });
});

test("Synchronisation during a slow merge", async () => {
  await h.approve(1);
  h.setChecks(GREEN);
  const asked = Promise.withResolvers<void>();
  const answer = Promise.withResolvers<void>();
  h.shipForge.intercept("squashMerge", async (run) => {
    asked.resolve();
    await answer.promise;
    return run();
  });
  const merging = h.merge();
  await asked.promise;
  const readsBefore = reads();
  const syncing = h.service.sync();
  expect((await h.shipment())?.stage).toBe("merging");
  expect(reads()).toBe(readsBefore);
  answer.resolve();
  expect(must(await merging).stage).toBe("merged");
  await syncing;
  expect((await h.shipment())?.stage).toBe("merged");
  expect(h.changes.recorded).toHaveLength(1);
});

test("a failing change does not stop the others, in any stage of the run", async () => {
  h.addChange(OTHER, "other", "Other", "o1");
  h.gates.approve(CAP, gateId(1));
  h.gates.approve(OTHER, gateId(2));
  const approved = h.gates.approved.bind(h.gates);
  h.gates.approved = async (id, ...phase) => {
    if (id === CAP) throw new Error("token secret-token");
    return approved(id, ...phase);
  };
  await h.service.sync();
  expect((await h.shipment(OTHER))?.stage).toBe("open");
  expect(await h.shipment()).toBeUndefined();
  expect(h.logger.logs.filter((l) => l.level === "error")).toEqual([
    {
      level: "error",
      msg: "shipping synchronisation of a change failed",
      fields: { changeId: CAP, error: "Error" },
    },
  ]);
});

test("Merge commit not in the clone yet", async () => {
  await h.approve(1);
  h.forge.mergeOnForge(REPO, 1);
  h.git.unknownMerges.add("squash-1");
  h.clock.advance(300_000);
  await h.service.sync();
  expect(await h.shipment()).toMatchObject({
    stage: "unrecorded",
    problem: { step: "record", code: "merge-commit-missing" },
  });
  h.git.unknownMerges.clear();
  await h.service.sync();
  expect(await h.shipment()).toMatchObject({ stage: "merged", mergeSha: "squash-1" });
  expect(h.changes.recorded).toEqual([{ id: CAP, sha: "squash-1" }]);
  expect(h.shipForge.count("createPullRequest")).toBe(1);
});
