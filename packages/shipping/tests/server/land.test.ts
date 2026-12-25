import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { CAP, GREEN, REPO, must, setupShipping, type Harness } from "./test-support.ts";

let h: Harness;
beforeEach(async () => {
  h = await setupShipping();
  await h.approve(1);
  h.setChecks(GREEN);
});
afterEach(() => h.dispose());

const mergeOnForge = async () => {
  h.forge.mergeOnForge(REPO, 1);
  h.clock.advance(300_000);
  await h.service.sync();
};
const problem = async () => (await h.shipment())?.problem;
const invalidDocs = () =>
  h.changes.issues.set(CAP, [
    { code: "invalid-docs", message: "document text", subject: "Per-IP cap" },
  ]);

describe("landing a merged pull request", () => {
  test("Main clone cannot be fast-forwarded", async () => {
    h.git.failNext("updateMain", "not-fast-forward");
    const landed = must(await h.merge());
    expect(landed).toMatchObject({ stage: "landing", mergeSha: "squash-1" });
    expect(await problem()).toEqual({
      step: "main-clone",
      code: "not-fast-forward",
      message: "the main clone could not be fast-forwarded (not-fast-forward)",
    });
    expect(h.changes.recorded).toEqual([]);
    await h.service.sync();
    expect((await h.shipment())?.stage).toBe("merged");
    expect(h.changes.recorded).toEqual([{ id: CAP, sha: "squash-1" }]);
  });

  test("Problem reaches the board", async () => {
    for (let i = 0; i < 2; i++) h.git.failNext("updateMain", "dirty");
    const count = () => h.eventTypes().filter((t) => t === "shipment.changed").length;
    const updateMain = h.git.updateMain.bind(h.git);
    let beforeFailure = 0;
    h.git.updateMain = (id, sha) => {
      beforeFailure = count();
      return updateMain(id, sha);
    };
    must(await h.merge());
    const after = count();
    expect(after - beforeFailure).toBe(1);
    const problems = h.bus.published.filter((e) => e.type === "shipment.changed").at(-1);
    expect(problems?.payload).toEqual({
      changeId: CAP,
      version: (await h.shipment())!.version,
    } as never);
    await h.service.sync();
    expect(await problem()).toMatchObject({ code: "dirty" });
    expect(count()).toBe(after);
  });

  test("Stop between the merge and the record", async () => {
    h.changes.onMerged = async () => {
      throw new Error("stopped");
    };
    await expect(h.merge()).rejects.toThrow("stopped");
    expect((await h.shipment())?.stage).toBe("landing");
    const reads = h.shipForge.count("getPullRequest");
    h.changes.onMerged = async (id) => {
      const s = (await h.shipment(id))!;
      if (s.stage !== "landing") throw new Error(`unexpected ${s.stage}`);
      await h.repo().save({ ...s, stage: "merged", version: s.version + 1 }, s.version);
    };
    await h.restart().sync();
    expect((await h.shipment())?.stage).toBe("merged");
    expect(h.changes.recorded).toHaveLength(1);
    expect(h.shipForge.count("getPullRequest")).toBe(reads);
  });

  test("a change whose worktree was deleted by hand is recorded merged", async () => {
    h.git.failNext("clean", "not-found");
    await mergeOnForge();
    expect((await h.shipment())?.stage).toBe("merged");
  });

  test.each(["head", "updateMain"] as const)("a failed %s keeps the landing", async (op) => {
    h.git.failNext(op, "git-failed");
    await mergeOnForge();
    expect(await h.shipment()).toMatchObject({
      stage: "landing",
      problem: { step: "main-clone", code: "git-failed" },
    });
    await h.service.sync();
    expect((await h.shipment())?.stage).toBe("merged");
  });

  test("a project disconnected while landing recovers once connected", async () => {
    h.git.failNext("updateMain", "dirty");
    must(await h.merge());
    h.shipForge.failure = "not-connected";
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({
      stage: "landing",
      problem: { step: "main-clone", code: "not-connected" },
    });
    h.shipForge.failure = undefined;
    await h.service.sync();
    expect((await h.shipment())?.stage).toBe("merged");
  });
});

describe("merge that cannot be recorded", () => {
  test("Living docs changed by another merge", async () => {
    invalidDocs();
    await mergeOnForge();
    expect(await h.shipment()).toMatchObject({ stage: "unrecorded", mergeSha: "squash-1" });
    expect(await problem()).toEqual({
      step: "record",
      code: "phase-incomplete",
      message: "the merge could not be recorded (phase-incomplete): invalid-docs Per-IP cap",
    });
    expect(await h.returnTo("define")).toBe("done");
    expect((await h.shipment())?.stage).toBe("unrecorded");
  });

  test("Abandon after a refused record", async () => {
    invalidDocs();
    await mergeOnForge();
    await h.abandon();
    await h.service.sync();
    expect((await h.shipment())?.stage).toBe("abandoned");
  });

  test("an abandon while an unrecorded landing is repeated is kept", async () => {
    invalidDocs();
    await mergeOnForge();
    h.changes.issues.set(CAP, [{ code: "spec-conflict", message: "text" }]);
    const updateMain = h.git.updateMain.bind(h.git);
    h.git.updateMain = async (id, sha) => {
      await h.abandon();
      return updateMain(id, sha);
    };
    await h.service.sync();
    expect((await h.shipment())?.stage).toBe("abandoned");
  });

  test("New commits are not recorded as merged", async () => {
    invalidDocs();
    await mergeOnForge();
    h.changes.issues.clear();
    await h.returnTo("build");
    h.git.commit(CAP, "c2");
    await h.service.sync();
    h.backToShip();
    await h.service.sync();
    expect(await h.shipment()).toMatchObject({ stage: "unrecorded" });
    await h.approve(2);
    expect(h.changes.recorded).toEqual([]);
    expect(await h.shipment()).toMatchObject({ stage: "open", pull: { number: 2 } });
  });

  test("an unrecorded landing is not repeated without an approved gate", async () => {
    invalidDocs();
    await mergeOnForge();
    h.changes.issues.clear();
    await h.returnTo("define");
    h.backToShip();
    const updates = h.git.mainUpdates.length;
    await h.service.sync();
    expect((await h.shipment())?.stage).toBe("unrecorded");
    expect(h.git.mainUpdates).toHaveLength(updates);
  });

  test("Dirty main clone after a refusal", async () => {
    invalidDocs();
    await mergeOnForge();
    const before = await h.shipment();
    h.git.failNext("updateMain", "dirty");
    await h.service.sync();
    expect(await h.shipment()).toEqual(before);
    await h.abandon();
    expect((await h.shipment())?.stage).toBe("abandoned");
  });

  test("a repeat with the same refusal writes nothing", async () => {
    invalidDocs();
    await mergeOnForge();
    const before = await h.shipment();
    const updates = h.git.mainUpdates.length;
    await h.service.sync();
    expect(await h.shipment()).toEqual(before);
    expect(h.git.mainUpdates).toHaveLength(updates + 1);
  });

  test("Merge commit removed from the integration branch", async () => {
    h.git.missing.add("squash-1");
    await mergeOnForge();
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      problem: { step: "record", code: "merge-commit-missing" },
    });
  });

  test("a pull request merged into another branch is not recorded", async () => {
    h.forge.retarget(REPO, 1, "release");
    await mergeOnForge();
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      problem: { step: "record", code: "base-changed" },
    });
  });
});

describe("merge made on the forge", () => {
  test("Merged on the forge", async () => {
    await mergeOnForge();
    expect(await h.shipment()).toMatchObject({ stage: "merged", mergeSha: "squash-1" });
    expect(h.git.mainUpdates).toEqual(["squash-1"]);
    expect(h.changes.recorded).toEqual([{ id: CAP, sha: "squash-1" }]);
  });

  test("Unpushed commits", async () => {
    h.git.commit(CAP, "c2");
    await mergeOnForge();
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      problem: {
        step: "record",
        code: "head-moved",
        message:
          "the merged pull request does not have the head of the change branch, a new Ship gate publishes the other commits",
      },
    });
    expect(h.changes.recorded).toEqual([]);
  });

  test("a branch that is gone is a moved head", async () => {
    h.git.removeBranch(CAP);
    await mergeOnForge();
    expect(await problem()).toMatchObject({ code: "head-moved" });
  });

  test("Merged while a second publish fails", async () => {
    h.git.commit(CAP, "c2");
    h.git.failNext("exportAndPush", "push-rejected");
    await h.approve(2);
    h.git.commit(CAP, "c3");
    await h.service.sync();
    expect(await problem()).toMatchObject({ code: "approval-outdated" });
    await mergeOnForge();
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      problem: { code: "head-moved" },
    });
  });

  test("Merged while the change is in build", async () => {
    await h.returnTo("build");
    await mergeOnForge();
    expect(await h.shipment()).toMatchObject({
      stage: "unrecorded",
      problem: { step: "record", code: "not-in-ship-phase" },
    });
  });
});
