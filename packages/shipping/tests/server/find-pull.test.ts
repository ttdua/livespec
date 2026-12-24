import { expect, test } from "bun:test";
import { findPull } from "../../src/server/find-pull.ts";
import { REPO, must, setupShipping, type Harness } from "./test-support.ts";

const BRANCH = "livespec/per-ip-cap";

async function withPulls(
  run: (h: Harness, find: () => ReturnType<typeof findPull>) => Promise<void>,
) {
  const h = await setupShipping();
  try {
    const target = must(await h.shipForge.forProject());
    await run(h, () => findPull(target, BRANCH, "wanted"));
  } finally {
    await h.dispose();
  }
}

const open = async (h: Harness, head: string, title: string) => {
  h.forge.setBranchHead(REPO, head, "sha");
  must(await h.forge.createPullRequest(REPO, { title, body: "", head, base: "main" }));
};
const readNumbers = (h: Harness) =>
  h.shipForge.calls.filter((c) => c.op === "getPullRequest").map((c) => c.args[1]);

test("pull requests with the expected title are read first, then the others by number", () =>
  withPulls(async (h, find) => {
    await open(h, "a", "one");
    await open(h, BRANCH, "edited");
    await open(h, "c", "wanted");
    expect(must(await find())?.number).toBe(2);
    expect(readNumbers(h)).toEqual([3, 1, 2]);
  }));

test("a pull request into the integration branch is preferred, another base is the fallback", () =>
  withPulls(async (h, find) => {
    h.forge.setBranchHead(REPO, BRANCH, "sha");
    const into = async (base: string) =>
      must(
        await h.forge.createPullRequest(REPO, { title: "wanted", body: "", head: BRANCH, base }),
      );
    await into("release");
    await into("next");
    expect(must(await find())?.number).toBe(1);
    await into("main");
    expect(must(await find())?.number).toBe(3);
  }));

test("issues, closed pull requests and other branches are not answers", () =>
  withPulls(async (h, find) => {
    must(await h.forge.createIssue(REPO, { title: "wanted", body: "" }));
    await open(h, BRANCH, "wanted");
    await open(h, "other", "wanted");
    must(await h.forge.closePullRequest(REPO, 2));
    expect(must(await find())).toBeUndefined();
    expect(readNumbers(h)).toEqual([3]);
  }));

test("a pull request from a fork is not an answer, even with the expected title", () =>
  withPulls(async (h, find) => {
    h.forge.openForkPull(REPO, { title: "wanted", body: "", head: BRANCH, base: "main" });
    expect(must(await find())).toBeUndefined();
    await open(h, BRANCH, "edited");
    expect(must(await find())?.number).toBe(2);
  }));

test("a pull request closed after the list is not an answer", () =>
  withPulls(async (h, find) => {
    await open(h, BRANCH, "wanted");
    h.shipForge.intercept("getPullRequest", async (run) => {
      await h.forge.closePullRequest(REPO, 1);
      return run();
    });
    expect(must(await find())).toBeUndefined();
  }));

test.each(["listOpenItems", "getPullRequest"] as const)("a failed %s is answered", (op) =>
  withPulls(async (h, find) => {
    await open(h, BRANCH, "wanted");
    h.forge.failNext(op, "rate-limited");
    expect(await find()).toMatchObject({ ok: false, error: { code: "rate-limited" } });
  }),
);
