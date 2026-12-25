import { describe, expect, test } from "bun:test";
import { domainError, err } from "@livespec/contracts";
import { findMergedPull, findPull } from "../../src/server/find-pull.ts";
import { CAP, REPO, must, setupShipping, type Harness } from "./test-support.ts";

const BRANCH = "livespec/per-ip-cap";
const CHANGE = { id: CAP, name: "per-ip-cap" };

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

test("the newest merged pull request into the integration branch is taken, no other", () =>
  withPulls(async (h) => {
    const target = must(await h.shipForge.forProject());
    const find = async () => must(await findMergedPull(h.deps, target, CHANGE, "sha"))?.pull.number;
    h.forge.setBranchHead(REPO, BRANCH, "sha");
    for (const base of ["main", "main", "release"]) {
      const pr = { title: "per-ip-cap: x", body: "", head: BRANCH, base };
      must(await h.forge.createPullRequest(REPO, pr));
    }
    expect(await find()).toBeUndefined();
    h.forge.mergeOnForge(REPO, 3);
    expect(await find()).toBeUndefined();
    h.forge.mergeOnForge(REPO, 1);
    h.forge.mergeOnForge(REPO, 2);
    expect(await find()).toBe(2);
  }));

describe("a merged candidate that cannot be read", () => {
  /** Two merged pull requests of the branch; the newer one, read first, answers `details`. */
  const search = (code: "unavailable" | "rate-limited", details?: Record<string, unknown>) =>
    withPulls(async (h) => {
      h.forge.setBranchHead(REPO, BRANCH, "sha");
      for (const number of [1, 2]) {
        const pr = { title: "per-ip-cap: x", body: "", head: BRANCH, base: "main" };
        must(await h.forge.createPullRequest(REPO, pr));
        h.forge.mergeOnForge(REPO, number);
      }
      h.shipForge.intercept("getPullRequest", async () => err(domainError(code, "x", details)));
      const target = must(await h.shipForge.forProject());
      found = await findMergedPull(h.deps, target, CHANGE, "sha");
    });
  let found: Awaited<ReturnType<typeof findMergedPull>>;

  test.each([
    ["another branch", { head: "livespec/other" }],
    ["the same branch of a fork", { head: BRANCH, fromFork: true }],
  ])("of %s is skipped", async (_name, details) => {
    await search("unavailable", details);
    expect(must(found)?.pull.number).toBe(1);
  });

  test.each([
    ["the change's branch", "unavailable", { head: BRANCH }],
    ["no details", "unavailable", undefined],
    ["a head that is no text", "unavailable", { head: 7 }],
    ["an empty head", "unavailable", { head: "" }],
    ["a fork mark that is not true", "unavailable", { head: BRANCH, fromFork: "yes" }],
    ["another failure", "rate-limited", { head: "livespec/other" }],
  ] as const)("with %s stops the search", async (_name, code, details) => {
    await search(code, details);
    expect(found).toMatchObject({ ok: false, error: { code } });
  });
});

test.each([
  ["is skipped while the repository is listed", false],
  ["stops the search after a lost access", true],
] as const)("a merged candidate that is gone %s", (_name, isHidden) =>
  withPulls(async (h) => {
    h.forge.setBranchHead(REPO, BRANCH, "sha");
    await open(h, BRANCH, "per-ip-cap: x");
    h.forge.mergeOnForge(REPO, 1);
    h.forge.failNext("getPullRequest", "not-found");
    h.shipForge.intercept("getPullRequest", async (run) => {
      h.shipForge.isHidden = isHidden;
      return run();
    });
    const target = must(await h.shipForge.forProject());
    const found = await findMergedPull(h.deps, target, CHANGE, "sha");
    if (isHidden) expect(found).toMatchObject({ ok: false, error: { code: "not-found" } });
    else expect(must(found)).toBeUndefined();
  }),
);
