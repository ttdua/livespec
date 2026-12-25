import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { ChangeId } from "@livespec/contracts";
import { systemClock } from "@livespec/contracts/system";
import type { Shipment } from "@livespec/shipping";
import { REPO } from "./support/app-setup.ts";
import { must, shippingWorld } from "./support/shipping-world.ts";

const BRANCH = "livespec/per-ip-cap";

let w: Awaited<ReturnType<typeof shippingWorld>>;
beforeEach(async () => {
  w = await shippingWorld({ gitea: true });
});
afterEach(() => w.dispose());

const pullNumbers = async () =>
  must(await w.forge.searchItems(REPO, "per-ip-cap"))
    .filter((item) => item.kind === "pull-request")
    .map((item) => item.number);

/** Someone merges the pull request on the forge at the head it has there. */
async function mergeOnForge(number: number): Promise<void> {
  const { headSha } = must(await w.forge.getPullRequest(REPO, number));
  const opts = { expectedHeadSha: headSha, title: "T", message: "M" };
  must(await w.forge.squashMerge(REPO, number, opts));
}

/** Resolves when the publish of a new approval ended, whether it is right or not. */
const ended = (id: ChangeId): Promise<Shipment> =>
  w.stored(id, ({ stage }) => stage === "open" || stage === "merged");

/** Nothing was recorded or cleaned up, and `head` is published by pull request `number` only. */
async function expectPublished(id: ChangeId, number: number, head: string) {
  expect(await w.shipmentOf(id)).toMatchObject({
    stage: "open",
    pull: { number, headSha: head, state: "open" },
  });
  expect(must(await w.changes.get(id)).state.stage).toBe("started");
  expect(await w.runEffects()).toEqual([]);
  expect(w.forgeSide.deletedBranches).toEqual([]);
  expect(must(await w.git.resolveRef(w.worktreeOf("per-ip-cap"), "HEAD"))).toBe(head);
  expect(await w.remoteHead(BRANCH)).toBe(head);
}

/** The user merges `number`; only now the change is recorded and its work removed. */
async function expectMergedAndCleaned(id: ChangeId, number: number, head: string) {
  expect(await w.merge(id)).toMatchObject({ stage: "merged", pull: { number, headSha: head } });
  expect(await w.runEffects()).toEqual(["shipping.clean-up:done", "shipping.close-issues:done"]);
  expect(w.forgeSide.deletedBranches).toEqual([BRANCH]);
  const branches = must(await w.git.listWorktrees(w.clonePath)).map((t) => t.branch);
  expect(branches).toEqual(["main"]);
}

test("the Gitea API of the tests answers the labels of an issue", async () => {
  const adapter = w.gitea.adapter(systemClock);
  must(await w.forge.ensureLabel(REPO, { name: "bug", color: "ededed" }));
  must(await w.forge.addLabels(REPO, 1, ["bug", "livespec:per-ip-cap"]));

  const issue = must(await adapter.getIssue(REPO, 1));

  expect(issue.labels).toEqual(["bug", "livespec:per-ip-cap"]);
});

describe("later commits on Gitea are never recorded as merged", () => {
  test("Second pull request fails once", async () => {
    const id = await w.shipReady();
    const first = await w.publish(id);
    await mergeOnForge(first.number);
    const later = await w.commit("per-ip-cap", "later.ts");
    const failed = w.stored(id, (s) => s.problem?.code === "unavailable");
    w.forge.failNext("createPullRequest", "unavailable");
    await w.approveShipGate(id);
    await failed;
    expect(await w.remoteHead(BRANCH)).toBe(later);

    await w.shipping.sync();

    await expectPublished(id, first.number + 1, later);
    await expectMergedAndCleaned(id, first.number + 1, later);
  });

  test("a merge between the read and the push of a new approval", async () => {
    const id = await w.shipReady();
    const first = await w.publish(id);
    const later = await w.commit("per-ip-cap", "later.ts");
    w.gitea.after(`GET /pulls/${first.number}`, () => mergeOnForge(first.number));
    const done = ended(id);
    await w.approveShipGate(id);
    await w.shipping.sync();
    await done;

    const merged = must(await w.forge.getPullRequest(REPO, first.number));
    expect(merged).toMatchObject({ state: "merged", headSha: first.headSha });
    await expectPublished(id, first.number + 1, later);
    await expectMergedAndCleaned(id, first.number + 1, later);
  });

  test("Merged on the forge during a push", async () => {
    const id = await w.shipReady();
    const first = await w.publish(id);
    const later = await w.commit("per-ip-cap", "later.ts");
    const push = w.git.push.bind(w.git);
    w.git.push = async (...of) => {
      w.git.push = push;
      await mergeOnForge(first.number);
      const pushed = await push(...of);
      w.gitea.movePullRef(first.number, later);
      return pushed;
    };
    await w.approveShipGate(id);
    await w.shipping.publishApproved(id);
    const named = must(await w.gitea.adapter(systemClock).getPullRequest(REPO, first.number));
    expect(named).toMatchObject({ state: "merged", headSha: later });
    await w.shipping.sync();

    await expectPublished(id, first.number + 1, later);
    await expectMergedAndCleaned(id, first.number + 1, later);
  });

  test("Pull request merged before it was stored", async () => {
    const id = await w.shipReady();
    const failed = w.stored(id, (s) => s.problem?.code === "unavailable");
    w.gitea.after("POST /pulls", async () => {
      throw new Error("the answer is lost");
    });
    await w.approveShipGate(id);
    await failed;
    const [number = 0] = await pullNumbers();
    await mergeOnForge(number);
    must(await w.forge.deleteBranch(REPO, BRANCH));

    await w.shipping.sync();

    expect(await w.shipmentOf(id)).toMatchObject({ stage: "merged", pull: { number } });
    expect(await pullNumbers()).toEqual([number]);
  });
});
