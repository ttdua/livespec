import { expect, test } from "bun:test";
import { systemClock } from "@livespec/contracts/system";
import { REPO } from "./support/app-setup.ts";
import { must, shippingWorld } from "./support/shipping-world.ts";

const BRANCH = "livespec/per-ip-cap";

test("an unknown route of the Gitea API fails the test", async () => {
  const w = await shippingWorld({ gitea: true });
  const read = await w.gitea.adapter(systemClock).ensureLabel(REPO, { name: "l", color: "fff" });
  expect(!read.ok && read.error.code).toBe("unavailable");
  await expect(w.dispose()).rejects.toThrow("GET /labels");
});

test("an answer that a test loses on purpose fails nothing", async () => {
  const w = await shippingWorld({ gitea: true });
  w.gitea.after("GET /issues", async () => {
    throw new Error("the answer is lost");
  });
  expect((await w.gitea.adapter(systemClock).listOpenItems(REPO)).ok).toBe(false);
  await w.dispose();
});

test("a deleted branch exists again after a push", async () => {
  const w = await shippingWorld({ gitea: true });
  try {
    const { number, headSha } = await w.publish(await w.shipReady());
    const forge = w.gitea.adapter(systemClock);
    must(await forge.deleteBranch(REPO, BRANCH));
    expect(await w.forgeSide.branchHead(BRANCH)).toBeUndefined();
    const pr = { title: "T", body: "B", head: BRANCH, base: "main" };
    must(await forge.closePullRequest(REPO, number));
    expect((await forge.createPullRequest(REPO, pr)).ok).toBe(false);

    await w.pushByHand(w.worktreeOf("per-ip-cap"), BRANCH);

    expect(await w.forgeSide.branchHead(BRANCH)).toBe(headSha);
    expect(must(await forge.createPullRequest(REPO, pr))).toMatchObject({ head: BRANCH, headSha });
  } finally {
    await w.dispose();
  }
});
