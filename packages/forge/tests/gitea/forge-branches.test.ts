import { describe, expect, test } from "bun:test";
import { nth } from "../support/lookup.ts";
import { tokenFailingAfter, type ScriptedAnswer } from "../rest/test-support.ts";
import { REPO, setup, urlOf } from "./forge-test-kit.ts";

const pullJson = (fields: object = {}) => ({
  number: 9,
  title: "T",
  body: "B",
  state: "open",
  merged: false,
  head: { label: "feature", ref: "feature", sha: "abc", repo: { id: 1 } },
  base: { ref: "main", repo: { id: 1 } },
  html_url: "https://git.example:3000/acme/app/pulls/9",
  ...fields,
});
const statuses = (...names: readonly string[]) => ({
  status: 200,
  body: {
    state: "success",
    statuses: names.map((context) => ({ context, status: "success", target_url: null })),
  },
});
const requiring = (...status_check_contexts: readonly string[]) => ({
  status: 200,
  body: { name: "main", enable_status_check: true, status_check_contexts },
});

const checksOf = (names: readonly string[], branch: ScriptedAnswer, base = "main") => {
  const t = setup([
    { status: 200, body: pullJson({ base: { ref: base, repo: { id: 1 } } }) },
    statuses(...names),
    branch,
  ]);
  return { ...t, result: t.forge.getChecks(REPO, 9) };
};

describe("Gitea required checks", () => {
  test("Named check is required", async () => {
    const t = checksOf(
      ["ci / go (pull_request)", "ci / ci-ok (pull_request)"],
      requiring("ci / ci-ok (pull_request)"),
    );
    const r = await t.result;
    expect(r.ok && r.value).toEqual({
      state: "success",
      checks: [
        { name: "ci / go (pull_request)", state: "success" },
        { name: "ci / ci-ok (pull_request)", state: "success", required: true },
      ],
    });
    expect(urlOf(nth(t.requests, 2).url).pathname).toBe("/api/v1/repos/acme/app/branches/main");
  });

  test("Pattern matches several checks", async () => {
    const r = await checksOf(["ci / go (linux/amd64)", "docs / build"], requiring("ci / *")).result;
    expect(r.ok && r.value.checks).toEqual([
      { name: "ci / go (linux/amd64)", state: "success", required: true },
      { name: "docs / build", state: "success" },
    ]);
  });

  test("Pattern without a report", async () => {
    const r = await checksOf([], requiring("e2e / *")).result;
    expect(r.ok && r.value).toEqual({
      state: "pending",
      checks: [{ name: "e2e / *", state: "pending", required: true }],
    });
  });

  test("Rate limit does not hide a required check", async () => {
    const r = await checksOf(["ci"], {
      status: 429,
      headers: { "retry-after": "900" },
      body: { message: "slow down" },
    }).result;
    expect(!r.ok && r.error.code).toBe("rate-limited");
  });

  test("Status check switched off", async () => {
    const r = await checksOf(["ci"], {
      status: 200,
      body: { enable_status_check: false, status_check_contexts: ["ci", "e2e"] },
    }).result;
    expect(r.ok && r.value.checks).toEqual([{ name: "ci", state: "success" }]);
  });

  test("a branch that is not shown marks no check", async () => {
    for (const branch of [
      { status: 403, body: { message: "no" } },
      { status: 404, body: { message: "no" } },
      { status: 200, body: { name: "main" } },
      { status: 200, body: { enable_status_check: true, status_check_contexts: null } },
    ]) {
      const r = await checksOf(["ci"], branch).result;
      expect(r.ok && r.value.checks).toEqual([{ name: "ci", state: "success" }]);
    }
  });

  const unauthorized = { status: 401, body: { message: "bad credentials" } };
  const limited = {
    status: 403,
    headers: { "retry-after": "900" },
    body: { message: "slow down" },
  };

  test("a repeated 401 on the branch read fails the call", async () => {
    const t = setup([
      { status: 200, body: pullJson() },
      statuses("ci"),
      unauthorized,
      unauthorized,
    ]);
    const r = await t.forge.getChecks(REPO, 9);
    expect(!r.ok && r.error.code).toBe("unauthorized");
  });

  test("a token read that fails before the branch read fails the call", async () => {
    for (const code of ["unauthorized", "not-found"] as const) {
      const t = setup(
        [{ status: 200, body: pullJson() }, statuses("ci")],
        tokenFailingAfter(2, code),
      );
      const r = await t.forge.getChecks(REPO, 9);
      expect(!r.ok && r.error.code).toBe(code);
    }
  });

  test("a gone branch read and a rate-limited 403 fail the call", async () => {
    const gone = await checksOf(["ci"], { status: 410, body: { message: "gone" } }).result;
    expect(!gone.ok && gone.error.code).toBe("not-found");
    const slow = await checksOf(["ci"], limited).result;
    expect(!slow.ok && slow.error.code).toBe("rate-limited");
  });

  test("another failed branch read fails the call", async () => {
    const r = await checksOf(["ci"], { status: 502, body: { message: "bad" } }).result;
    expect(!r.ok && r.error.code).toBe("unavailable");
  });

  test("the base branch name is one path segment", async () => {
    const t = checksOf([], requiring(), "release/1.x");
    await t.result;
    expect(urlOf(nth(t.requests, 2).url).pathname).toBe(
      "/api/v1/repos/acme/app/branches/release%2F1.x",
    );
  });
});

describe("Gitea branch deletion", () => {
  const remove = (answer: ScriptedAnswer) => {
    const t = setup([answer]);
    return { ...t, result: t.forge.deleteBranch(REPO, "livespec/per-ip-cap") };
  };

  test("Branch deleted", async () => {
    const t = remove({ status: 204 });
    expect((await t.result).ok).toBe(true);
    expect(nth(t.requests, 0).method).toBe("DELETE");
    expect(urlOf(nth(t.requests, 0).url).pathname).toBe(
      "/api/v1/repos/acme/app/branches/livespec/per-ip-cap",
    );
    expect(t.tracer.spans.map((s) => s.name)).toEqual(["forge.gitea.deleteBranch"]);
  });

  test("Branch already gone", async () => {
    const r = await remove({ status: 404, body: { message: "not found" } }).result;
    expect(r.ok).toBe(true);
  });

  test("a token read that fails deletes nothing and fails", async () => {
    for (const code of ["unauthorized", "not-found"] as const) {
      const t = setup([], tokenFailingAfter(0, code));
      const r = await t.forge.deleteBranch(REPO, "livespec/per-ip-cap");
      expect(!r.ok && r.error.code).toBe(code);
      expect(t.requests).toHaveLength(0);
    }
  });

  test("a repeated 401, a 410 and a rate-limited 403 fail", async () => {
    const unauthorized = { status: 401, body: { message: "bad credentials" } };
    const t = setup([unauthorized, unauthorized]);
    const denied = await t.forge.deleteBranch(REPO, "x");
    expect(!denied.ok && denied.error.code).toBe("unauthorized");
    const gone = await remove({ status: 410, body: { message: "gone" } }).result;
    expect(!gone.ok && gone.error.code).toBe("not-found");
    const limited = await remove({
      status: 403,
      headers: { "retry-after": "900" },
      body: { message: "slow down" },
    }).result;
    expect(!limited.ok && limited.error.code).toBe("rate-limited");
  });

  test("another failure keeps its code", async () => {
    const r = await remove({ status: 403, body: { message: "protected" } }).result;
    expect(!r.ok && r.error.code).toBe("unauthorized");
  });
});

describe("Gitea merge commit", () => {
  const read = async (fields: object, ...refs: ScriptedAnswer[]) => {
    const t = setup([{ status: 200, body: pullJson(fields) }, ...refs, { status: 200, body: [] }]);
    const r = await t.forge.getPullRequest(REPO, 9);
    if (!r.ok) throw new Error(r.error.code);
    return r.value;
  };

  test("Merged state", async () => {
    const pr = await read(
      { state: "closed", merged: true, merge_commit_sha: "def" },
      { status: 200, body: [{ ref: "refs/pull/9/head", object: { sha: "abc" } }] },
    );
    expect([pr.state, pr.mergeSha]).toEqual(["merged", "def"]);
  });

  test("an unmerged pull request has no merge commit", async () => {
    const pr = await read({ merge_commit_sha: "tmp" });
    expect("mergeSha" in pr).toBe(false);
  });
});

test("a 403 or 404 without a JSON body still counts by its status", async () => {
  const text = (status: number) => ({ status, body: "<html>not here</html>" });
  const reads = setup([{ status: 200, body: pullJson() }, statuses("ci"), text(404)]);
  const r = await reads.forge.getChecks(REPO, 9);
  expect(r.ok && r.value.checks).toEqual([{ name: "ci", state: "success" }]);
  const removal = setup([text(404)]);
  expect((await removal.forge.deleteBranch(REPO, "x")).ok).toBe(true);
});
