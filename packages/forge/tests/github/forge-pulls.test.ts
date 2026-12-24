import { nth } from "../support/lookup.ts";
import { describe, expect, test } from "bun:test";
import { MARKER, next, pages, REPO, setup, urlOf } from "./forge-test-kit.ts";

const pull = (extra: object = {}) => ({
  number: 9,
  title: "T",
  body: "b",
  state: "open",
  merged_at: null,
  head: { ref: "feat", sha: "abc", repo: { id: 1 } },
  base: { ref: "main", repo: { id: 1 } },
  html_url: "https://github.com/acme/app/pull/9",
  ...extra,
});
const comment = (id: number) => ({
  id,
  user: { login: "bob" },
  body: "c",
  created_at: "2026-10-21T07:00:00Z",
});
const json = (r: { body: string | undefined }): unknown => JSON.parse(r.body ?? "null");
const OK = { status: 200, body: [] };

describe("pull requests", () => {
  test("createPullRequest sends the marker and maps the answer", async () => {
    const t = setup([{ status: 201, body: pull() }]);
    const r = await t.forge.createPullRequest(REPO, {
      title: "T",
      body: "P",
      head: "feat",
      base: "main",
    });
    expect(r.ok && r.value).toMatchObject({ number: 9, comments: [], head: "feat", state: "open" });
    expect(urlOf(nth(t.requests, 0).url).pathname).toBe("/repos/acme/app/pulls");
    expect(json(nth(t.requests, 0))).toEqual({
      title: "T",
      body: `${MARKER}\n\nP`,
      head: "feat",
      base: "main",
    });
  });

  test("createPullRequest 422 already exists is conflict", async () => {
    const t = setup([
      {
        status: 422,
        body: { message: "Validation Failed: A pull request already exists for acme:feat." },
      },
    ]);
    const r = await t.forge.createPullRequest(REPO, {
      title: "T",
      body: "P",
      head: "feat",
      base: "main",
    });
    expect(!r.ok && r.error.code).toBe("conflict");
  });

  test("createPullRequest other 422 is invalid", async () => {
    const t = setup([{ status: 422, body: { message: "Validation Failed" } }]);
    const r = await t.forge.createPullRequest(REPO, {
      title: "T",
      body: "P",
      head: "feat",
      base: "main",
    });
    expect(!r.ok && r.error.code).toBe("invalid");
  });

  test("createPullRequest 422 with a body that is not JSON is invalid", async () => {
    const t = setup([{ status: 422, body: "<html>Unprocessable</html>" }]);
    const r = await t.forge.createPullRequest(REPO, {
      title: "T",
      body: "P",
      head: "feat",
      base: "main",
    });
    expect(!r.ok && r.error.code).toBe("invalid");
  });

  test("updatePullRequest omits body unless given", async () => {
    const t = setup([
      { status: 200, body: pull() },
      { status: 200, body: [comment(1)] },
      { status: 200, body: pull() },
      OK,
    ]);
    const r = await t.forge.updatePullRequest(REPO, 9, { title: "N" });
    expect(r.ok && r.value.comments).toHaveLength(1);
    expect(nth(t.requests, 0).method).toBe("PATCH");
    expect(json(nth(t.requests, 0))).toEqual({ title: "N" });
    await t.forge.updatePullRequest(REPO, 9, { body: "Q" });
    expect(json(nth(t.requests, 2))).toEqual({ body: `${MARKER}\n\nQ` });
  });

  test("getPullRequest reads the pull and its comments; merged_at means merged", async () => {
    const t = setup([
      { status: 200, body: pull({ state: "closed", merged_at: "2026-10-21T07:00:00Z" }) },
      OK,
    ]);
    const r = await t.forge.getPullRequest(REPO, 9);
    expect(r.ok && r.value.state).toBe("merged");
    expect(urlOf(nth(t.requests, 1).url).pathname).toBe("/repos/acme/app/issues/9/comments");
  });

  test("getPullRequest with eleven comment pages is unavailable", async () => {
    const t = setup([{ status: 200, body: pull() }, ...pages(11, (p) => [comment(p)])]);
    const r = await t.forge.getPullRequest(REPO, 9);
    expect(!r.ok && r.error.code).toBe("unavailable");
  });

  test("closePullRequest patches state closed", async () => {
    const t = setup([{ status: 200, body: pull() }]);
    expect((await t.forge.closePullRequest(REPO, 9)).ok).toBe(true);
    expect(urlOf(nth(t.requests, 0).url).pathname).toBe("/repos/acme/app/pulls/9");
    expect(json(nth(t.requests, 0))).toEqual({ state: "closed" });
  });
});

describe("checks and merge", () => {
  const noneRequired = [
    { status: 200, body: { name: "main", protected: false } },
    { status: 200, body: [] },
  ];
  const run = (name: string, conclusion: string) => ({
    name,
    status: "completed",
    conclusion,
    html_url: null,
  });

  test("getChecks reads pull, check runs and status", async () => {
    const t = setup([
      { status: 200, body: pull() },
      { status: 200, body: { total_count: 1, check_runs: [run("ci", "failure")] } },
      {
        status: 200,
        body: {
          state: "success",
          statuses: [{ context: "s", state: "success", target_url: null }],
        },
      },
      ...noneRequired,
    ]);
    const r = await t.forge.getChecks(REPO, 9);
    expect(r.ok && r.value.state).toBe("failure");
    expect(r.ok && r.value.checks.map((c) => c.name)).toEqual(["ci", "s"]);
    expect(nth(t.requests, 1).url).toBe(
      "https://api.github.com/repos/acme/app/commits/abc/check-runs?per_page=100",
    );
    expect(nth(t.requests, 2).url).toBe(
      "https://api.github.com/repos/acme/app/commits/abc/status?per_page=100",
    );
  });

  test("getChecks reads the combined status in one request despite a next link", async () => {
    const t = setup([
      { status: 200, body: pull() },
      { status: 200, body: { total_count: 0, check_runs: [] } },
      { status: 200, headers: next(2), body: { state: "pending", statuses: [] } },
      ...noneRequired,
    ]);
    const r = await t.forge.getChecks(REPO, 9);
    expect(r.ok).toBe(true);
    expect(t.requests).toHaveLength(5);
  });

  test("getChecks without runs or statuses is none", async () => {
    const t = setup([
      { status: 200, body: pull() },
      { status: 200, body: { total_count: 0, check_runs: [] } },
      { status: 200, body: { state: "pending", statuses: [] } },
      ...noneRequired,
    ]);
    const r = await t.forge.getChecks(REPO, 9);
    expect(r.ok && r.value).toEqual({ state: "none", checks: [] });
  });

  test("getChecks with eleven check-run pages is unavailable", async () => {
    const t = setup([
      { status: 200, body: pull() },
      ...pages(11, () => ({ total_count: 1, check_runs: [run("ci", "success")] })),
    ]);
    const r = await t.forge.getChecks(REPO, 9);
    expect(!r.ok && r.error.code).toBe("unavailable");
  });

  test("squashMerge sends the expected head and returns the sha", async () => {
    const t = setup([
      { status: 200, body: pull() },
      { status: 200, body: { sha: "def", merged: true } },
    ]);
    const r = await t.forge.squashMerge(REPO, 9, {
      expectedHeadSha: "abc",
      title: "T",
      message: "M",
    });
    expect(r).toEqual({ ok: true, value: { sha: "def" } });
    expect(nth(t.requests, 0).method).toBe("GET");
    expect(nth(t.requests, 1).method).toBe("PUT");
    expect(urlOf(nth(t.requests, 1).url).pathname).toBe("/repos/acme/app/pulls/9/merge");
    expect(json(nth(t.requests, 1))).toEqual({
      merge_method: "squash",
      sha: "abc",
      commit_title: "T",
      commit_message: "M",
    });
  });

  test("squashMerge already merged is conflict without a merge request", async () => {
    const t = setup([
      { status: 200, body: pull({ state: "closed", merged_at: "2026-10-21T07:00:00Z" }) },
    ]);
    const r = await t.forge.squashMerge(REPO, 9, {
      expectedHeadSha: "abc",
      title: "T",
      message: "M",
    });
    expect(!r.ok && r.error.code).toBe("conflict");
    expect(t.requests).toHaveLength(1);
  });

  test("squashMerge head differs is conflict without a merge request", async () => {
    const t = setup([{ status: 200, body: pull() }]);
    const r = await t.forge.squashMerge(REPO, 9, {
      expectedHeadSha: "not-the-head",
      title: "T",
      message: "M",
    });
    expect(!r.ok && r.error.code).toBe("conflict");
    expect(t.requests).toHaveLength(1);
  });

  test("squashMerge guard read 404 is not-found without a merge request", async () => {
    const t = setup([{ status: 404, body: { message: "Not Found" } }]);
    const r = await t.forge.squashMerge(REPO, 9, {
      expectedHeadSha: "abc",
      title: "T",
      message: "M",
    });
    expect(!r.ok && r.error.code).toBe("not-found");
    expect(t.requests).toHaveLength(1);
  });

  test.each([405, 409])("squashMerge %i is conflict", async (status) => {
    const t = setup([
      { status: 200, body: pull() },
      { status, body: { message: "x" } },
    ]);
    const r = await t.forge.squashMerge(REPO, 9, {
      expectedHeadSha: "abc",
      title: "T",
      message: "M",
    });
    expect(!r.ok && r.error.code).toBe("conflict");
  });
});
