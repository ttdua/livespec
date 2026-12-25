import { describe, expect, test } from "bun:test";
import type { RepoRef } from "../../../src/kernel/records.ts";
import { describeForgeContract } from "../../testing/forge.ts";
import { ManualClock } from "../clock/fake.ts";
import { InMemoryForge } from "./fake.ts";
import { mergeItemHits, withMarker } from "../../../src/ports/forge/port.ts";

const MARKER = "<!-- livespec -->";
const REPO: RepoRef = { host: "forge.test", owner: "acme", name: "app" };

function newForge(): InMemoryForge {
  const forge = new InMemoryForge({
    marker: MARKER,
    clock: new ManualClock(new Date("2026-01-01T00:00:00Z")),
  });
  forge.addRepository({ repo: REPO, defaultBranch: "main", private: false });
  forge.setBranchHead(REPO, "livespec/x", "sha-1");
  forge.setBranchHead(REPO, "main", "sha-0");
  return forge;
}

describe("InMemoryForge permissions", () => {
  test("Fake reports a read-only repository", async () => {
    const forge = newForge();
    const other: RepoRef = { host: "forge.test", owner: "acme", name: "ro" };
    forge.addRepository({
      repo: other,
      defaultBranch: "main",
      private: false,
      permissions: { push: false, issues: false },
    });
    const res = await forge.listRepositories();
    if (!res.ok) throw new Error("list failed");
    const find = (n: string) => res.value.find((r) => r.repo.name === n)?.permissions;
    expect(find("ro")).toEqual({ push: false, issues: false });
    expect(find("app")).toEqual({ push: true, issues: true });
  });
});

describeForgeContract(
  "InMemoryForge",
  () => ({
    forge: newForge(),
    repo: REPO,
    marker: MARKER,
    headBranch: "livespec/x",
    baseBranch: "main",
    settleMs: 0,
  }),
  {
    pushToHeadBranch: ({ forge, repo, headBranch }) => {
      if (!(forge instanceof InMemoryForge)) throw new Error("not the forge of this suite");
      forge.setBranchHead(repo, headBranch, "sha-2");
      return "sha-2";
    },
  },
);

const PR = { title: "T", body: "B", head: "livespec/x", base: "main" };

async function scenario(forge: InMemoryForge) {
  const issue = await forge.createIssue(REPO, { title: "I", body: "B" });
  const comment = await forge.comment(REPO, issue.ok ? issue.value.number : 0, "C");
  const pr = await forge.createPullRequest(REPO, PR);
  const number = pr.ok ? pr.value.number : 0;
  const merged = await forge.squashMerge(REPO, number, {
    expectedHeadSha: "sha-1",
    title: "T",
    message: "M",
  });
  const after = await forge.getPullRequest(REPO, number);
  return { issue, comment, pr, merged, after };
}

describe("InMemoryForge", () => {
  test("withMarker puts the marker, a blank line and the body", () => {
    expect(withMarker("M", "B")).toBe("M\n\nB");
  });

  test("same calls give same results", async () => {
    expect(await scenario(newForge())).toEqual(await scenario(newForge()));
  });

  test("setChecks with one failing check gives state failure listing it", async () => {
    const forge = newForge();
    const pr = await forge.createPullRequest(REPO, PR);
    const number = pr.ok ? pr.value.number : 0;
    const check = { name: "ci", state: "failure" as const };
    forge.setChecks(REPO, number, [check]);
    const checks = await forge.getChecks(REPO, number);
    expect(checks.ok && checks.value).toEqual({ state: "failure", checks: [check] });
  });

  async function opened(forge: InMemoryForge): Promise<number> {
    const pr = await forge.createPullRequest(REPO, PR);
    if (!pr.ok) throw new Error("create failed");
    return pr.value.number;
  }

  test("Required check that has not reported", async () => {
    const forge = newForge();
    const number = await opened(forge);
    forge.setChecks(REPO, number, [
      { name: "ci-ok", state: "success" },
      { name: "lint", state: "success" },
    ]);
    forge.setRequiredChecks(REPO, "main", ["ci-ok", "e2e"]);
    const checks = await forge.getChecks(REPO, number);
    expect(checks.ok && checks.value).toEqual({
      state: "pending",
      checks: [
        { name: "ci-ok", state: "success", required: true },
        { name: "lint", state: "success" },
        { name: "e2e", state: "pending", required: true },
      ],
    });
  });

  test("mergeOnForge merges a pull request without the merge command", async () => {
    const forge = newForge();
    const number = await opened(forge);
    const sha = forge.mergeOnForge(REPO, number);
    const read = await forge.getPullRequest(REPO, number);
    expect(read.ok && [read.value.state, read.value.mergeSha]).toEqual(["merged", sha]);
    expect(() => forge.mergeOnForge(REPO, number)).toThrow();
  });

  test("retarget changes the base and the checks required for it", async () => {
    const forge = newForge();
    const number = await opened(forge);
    forge.setRequiredChecks(REPO, "release", ["e2e"]);
    forge.retarget(REPO, number, "release");
    const read = await forge.getPullRequest(REPO, number);
    expect(read.ok && read.value.base).toBe("release");
    const checks = await forge.getChecks(REPO, number);
    expect(checks.ok && checks.value.checks).toEqual([
      { name: "e2e", state: "pending", required: true },
    ]);
  });

  test("setBranchHead moves the head of open pull requests from that branch", async () => {
    const forge = newForge();
    const merged = await opened(forge);
    forge.mergeOnForge(REPO, merged);
    const open = await opened(forge);
    forge.setBranchHead(REPO, "livespec/x", "sha-2");
    const headOf = async (n: number) => {
      const read = await forge.getPullRequest(REPO, n);
      return read.ok ? read.value.headSha : read.error.code;
    };
    expect(await headOf(open)).toBe("sha-2");
    expect(await headOf(merged)).toBe("sha-1");
  });

  test("failNext fails one call with the given code", async () => {
    const forge = newForge();
    forge.failNext("createIssue", "rate-limited");
    const first = await forge.createIssue(REPO, { title: "T", body: "B" });
    expect(!first.ok && first.error.code).toBe("rate-limited");
    const second = await forge.createIssue(REPO, { title: "T", body: "B" });
    expect(second.ok).toBe(true);
  });

  test("returned values are copies", async () => {
    const forge = newForge();
    const created = await forge.createIssue(REPO, { title: "T", body: "B", labels: ["a"] });
    if (!created.ok) throw new Error("create failed");
    Reflect.apply(Array.prototype.push, created.value.labels, ["tampered"]);
    const read = await forge.getIssue(REPO, created.value.number);
    expect(read.ok && read.value.labels).toEqual(["a"]);
  });

  test("operations on a repository that was not added are not found", async () => {
    const forge = newForge();
    const other = { host: "forge.test", owner: "acme", name: "other" };
    const result = await forge.getIssue(other, 1);
    expect(!result.ok && result.error.code).toBe("not-found");
  });

  test("seedItem places a merged pull request that search finds", async () => {
    const forge = newForge();
    forge.seedItem(REPO, {
      number: 30,
      kind: "pull-request",
      title: "seeded merged",
      state: "merged",
    });
    const hits = await forge.searchItems(REPO, "seeded merged");
    expect(hits.ok && hits.value).toEqual([
      {
        number: 30,
        kind: "pull-request",
        title: "seeded merged",
        state: "merged",
        url: "https://forge.test/acme/app/pull/30",
      },
    ]);
  });

  test("items search keeps a pull request when issues fill the cap", async () => {
    const forge = newForge();
    for (let n = 1; n <= 50; n++) {
      forge.seedItem(REPO, { number: n, kind: "issue", title: "flood", state: "open" });
    }
    forge.seedItem(REPO, { number: 100, kind: "pull-request", title: "flood pr", state: "open" });
    const hits = await forge.searchItems(REPO, "flood");
    expect(hits.ok && hits.value.length).toBe(50);
    expect(hits.ok && hits.value.some((h) => h.kind === "pull-request")).toBe(true);
  });

  test("seedItem raises the number counter past the seeded number", async () => {
    const forge = newForge();
    forge.seedItem(REPO, { number: 30, kind: "issue", title: "seeded", state: "open" });
    const next = await forge.createIssue(REPO, { title: "T", body: "B" });
    expect(next.ok && next.value.number).toBe(31);
  });

  test("seedItem refuses a used number and a merged issue", () => {
    const forge = newForge();
    forge.seedItem(REPO, { number: 5, kind: "issue", title: "a", state: "open" });
    expect(() =>
      forge.seedItem(REPO, { number: 5, kind: "issue", title: "b", state: "open" }),
    ).toThrow();
    expect(() =>
      forge.seedItem(REPO, { number: 6, kind: "issue", title: "c", state: "merged" }),
    ).toThrow();
  });

  test("setItemState changes the state an item is read with", async () => {
    const forge = newForge();
    forge.seedItem(REPO, { number: 5, kind: "issue", title: "a", state: "open" });
    forge.seedItem(REPO, { number: 6, kind: "pull-request", title: "b", state: "open" });
    forge.setItemState(REPO, 5, "closed");
    forge.setItemState(REPO, 6, "merged");
    const read = await forge.getItems(REPO, [5, 6]);
    expect(read.ok && read.value.map((i) => [i.number, i.state])).toEqual([
      [5, "closed"],
      [6, "merged"],
    ]);
    expect(() => forge.setItemState(REPO, 5, "merged")).toThrow();
    expect(() => forge.setItemState(REPO, 7, "closed")).toThrow();
  });

  test("an arranged failure of getItems is answered once", async () => {
    const forge = newForge();
    forge.failNext("getItems", "rate-limited");
    const failed = await forge.getItems(REPO, [1]);
    expect(!failed.ok && failed.error.code).toBe("rate-limited");
    expect((await forge.getItems(REPO, [1])).ok).toBe(true);
  });

  test("issues and pull requests share one number space", async () => {
    const forge = newForge();
    const issue = await forge.createIssue(REPO, { title: "T", body: "B" });
    const pr = await forge.createPullRequest(REPO, PR);
    expect(issue.ok && pr.ok && issue.value.number !== pr.value.number).toBe(true);
  });
});

describe("mergeItemHits", () => {
  const hit = (number: number, kind: "issue" | "pull-request") => ({
    number,
    kind,
    title: "t",
    state: "open" as const,
    url: "u",
  });

  test("keeps the first kind when a number appears in both lists", () => {
    const merged = mergeItemHits(
      [hit(7, "issue")],
      [hit(7, "pull-request"), hit(8, "pull-request")],
    );
    expect(merged.map((h) => [h.number, h.kind])).toEqual([
      [7, "issue"],
      [8, "pull-request"],
    ]);
  });

  test("interleaves so a full list of one kind keeps the other", () => {
    const issues = Array.from({ length: 60 }, (_, i) => hit(i + 1, "issue"));
    const merged = mergeItemHits(issues, [hit(500, "pull-request")]);
    expect(merged.length).toBe(50);
    expect(merged.some((h) => h.kind === "pull-request")).toBe(true);
  });
});

test("Pull request from a fork", async () => {
  const forge = newForge();
  const own = await forge.createPullRequest(REPO, PR);
  const fork = forge.openForkPull(REPO, PR);
  forge.setBranchHead(REPO, PR.head, "sha-2");
  const read = async (n: number) => {
    const pr = await forge.getPullRequest(REPO, n);
    if (!pr.ok) throw new Error("read failed");
    return pr.value;
  };
  const first = await read(own.ok ? own.value.number : 0);
  const second = await read(fork);
  expect(first.fromFork).toBeUndefined();
  expect(second).toMatchObject({ fromFork: true, head: PR.head, state: "open", body: "B" });
  expect(first.headSha).toBe("sha-2");
  expect(second.headSha).not.toBe("sha-2");
});

test("a pull request from a fork needs no branch in the repository", async () => {
  const forge = newForge();
  const number = forge.openForkPull(REPO, { ...PR, head: "only-in-the-fork" });
  const pr = await forge.getPullRequest(REPO, number);
  expect(pr.ok && pr.value.fromFork).toBe(true);
});
