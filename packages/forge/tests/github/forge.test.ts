import { nth } from "../support/lookup.ts";
import { describe, expect, test } from "bun:test";
import { pages, REPO, setup, urlOf } from "./forge-test-kit.ts";

const issue = (number: number, extra: object = {}) => ({
  number,
  title: `t${number}`,
  body: "b",
  state: "open",
  labels: [{ name: "bug" }],
  html_url: `https://github.com/acme/app/issues/${number}`,
  ...extra,
});
const comment = (id: number) => ({
  id,
  user: { login: "bob" },
  body: "c",
  created_at: "2026-10-21T07:00:00Z",
});
const repoJson = (name: string) => ({
  owner: { login: "acme" },
  name,
  default_branch: "main",
  private: true,
  permissions: { push: true, triage: false },
});

describe("issue reads", () => {
  test("listRepositories merges pages and maps them", async () => {
    const t = setup(pages(2, (p) => [repoJson(`r${p}`)]));
    const r = await t.forge.listRepositories();
    expect(r).toEqual({
      ok: true,
      value: [
        {
          repo: { host: "github.com", owner: "acme", name: "r1" },
          defaultBranch: "main",
          private: true,
          permissions: { push: true, issues: true },
        },
        {
          repo: { host: "github.com", owner: "acme", name: "r2" },
          defaultBranch: "main",
          private: true,
          permissions: { push: true, issues: true },
        },
      ],
    });
    const u = urlOf(nth(t.requests, 0).url);
    expect(u.pathname).toBe("/user/repos");
    expect(u.searchParams.get("per_page")).toBe("100");
    expect(u.searchParams.get("sort")).toBe("full_name");
  });

  test("listRepositories truncates at ten pages", async () => {
    const t = setup(pages(11, (p) => [repoJson(`r${p}`)]));
    const r = await t.forge.listRepositories();
    expect(r.ok && r.value.length).toBe(10);
    expect(t.requests).toHaveLength(10);
  });

  test("listOpenIssues merges pages and drops pull requests", async () => {
    const t = setup(pages(2, (p) => [issue(p), issue(p + 10, { pull_request: {} })]));
    const r = await t.forge.listOpenIssues(REPO);
    expect(r.ok && r.value.map((i) => i.number)).toEqual([1, 2]);
    const u = urlOf(nth(t.requests, 0).url);
    expect(u.pathname).toBe("/repos/acme/app/issues");
    expect(u.searchParams.get("state")).toBe("open");
    expect(u.searchParams.get("per_page")).toBe("100");
  });

  test("searchIssues sends one request and drops pull requests", async () => {
    const t = setup([
      {
        status: 200,
        body: { items: [issue(1), issue(2, { pull_request: {} })] },
        headers: { link: '<https://api.github.com/p?page=2>; rel="next"' },
      },
    ]);
    const r = await t.forge.searchIssues(REPO, 'login "x"');
    expect(r.ok && r.value.map((i) => i.number)).toEqual([1]);
    expect(t.requests).toHaveLength(1);
    const u = urlOf(nth(t.requests, 0).url);
    expect(u.pathname).toBe("/search/issues");
    expect(u.searchParams.get("q")).toBe('login "x" repo:acme/app is:issue');
    expect(u.searchParams.get("per_page")).toBe("50");
  });

  test("open items keep pull requests", async () => {
    const t = setup(pages(1, () => [issue(1), issue(2, { pull_request: {} })]));
    const r = await t.forge.listOpenItems(REPO);
    expect(r.ok && r.value.map((i) => [i.number, i.kind])).toEqual([
      [1, "issue"],
      [2, "pull-request"],
    ]);
  });

  test("items search covers both kinds", async () => {
    const t = setup([
      { status: 200, body: { items: [issue(1)] } },
      { status: 200, body: { items: [issue(2, { pull_request: {} })] } },
    ]);
    const r = await t.forge.searchItems(REPO, "login");
    expect(r.ok && r.value.map((i) => [i.number, i.kind])).toEqual([
      [1, "issue"],
      [2, "pull-request"],
    ]);
    expect(t.requests).toHaveLength(2);
    const queries = t.requests.map((q) => urlOf(q.url).searchParams.get("q"));
    expect(queries).toEqual([
      "login repo:acme/app is:issue",
      "login repo:acme/app is:pull-request",
    ]);
  });

  test("items search keeps a pull request when the issue search is full", async () => {
    const fifty = Array.from({ length: 50 }, (_, i) => issue(i + 1));
    const t = setup([
      { status: 200, body: { items: fifty } },
      { status: 200, body: { items: [issue(100, { pull_request: {} })] } },
    ]);
    const r = await t.forge.searchItems(REPO, "login");
    expect(r.ok && r.value.length).toBe(50);
    expect(r.ok && r.value.some((i) => i.number === 100 && i.kind === "pull-request")).toBe(true);
  });

  test("items search de-duplicates by number across the two kinds", async () => {
    const t = setup([
      { status: 200, body: { items: [issue(7)] } },
      { status: 200, body: { items: [issue(7, { pull_request: {} })] } },
    ]);
    const r = await t.forge.searchItems(REPO, "login");
    expect(r.ok && r.value.map((i) => i.number)).toEqual([7]);
  });

  test("merged pull request state", async () => {
    const merged = issue(3, {
      pull_request: { merged_at: "2026-10-21T07:00:00Z" },
      state: "closed",
    });
    const t = setup([
      { status: 200, body: { items: [] } },
      { status: 200, body: { items: [merged] } },
    ]);
    const r = await t.forge.searchItems(REPO, "login");
    expect(r.ok && r.value).toEqual([
      {
        number: 3,
        kind: "pull-request",
        title: "t3",
        state: "merged",
        url: "https://github.com/acme/app/issues/3",
      },
    ]);
  });

  test("getIssue reads the issue and every comment page", async () => {
    const t = setup([{ status: 200, body: issue(7) }, ...pages(2, (p) => [comment(p)])]);
    const r = await t.forge.getIssue(REPO, 7);
    expect(r.ok && r.value.comments.map((c) => c.id)).toEqual(["1", "2"]);
    expect(r.ok && r.value.labels).toEqual(["bug"]);
    expect(urlOf(nth(t.requests, 1).url).pathname).toBe("/repos/acme/app/issues/7/comments");
  });

  test("getIssue with eleven comment pages is unavailable", async () => {
    const t = setup([{ status: 200, body: issue(7) }, ...pages(11, (p) => [comment(p)])]);
    const r = await t.forge.getIssue(REPO, 7);
    expect(!r.ok && r.error.code).toBe("unavailable");
  });

  test("getIssue of a pull request is not-found", async () => {
    const t = setup([{ status: 200, body: issue(7, { pull_request: {} }) }]);
    const r = await t.forge.getIssue(REPO, 7);
    expect(!r.ok && r.error.code).toBe("not-found");
  });

  test("getIssue 404 is not-found and the span records it", async () => {
    const t = setup([{ status: 404, body: { message: "Not Found" } }]);
    const r = await t.forge.getIssue(REPO, 7);
    expect(!r.ok && r.error.code).toBe("not-found");
    expect(t.tracer.spans).toEqual([
      {
        name: "forge.github.getIssue",
        attributes: {
          "forge.host": "github.com",
          "forge.repo": "acme/app",
          "error.code": "not-found",
        },
      },
    ]);
  });

  test("a malformed answer is unavailable", async () => {
    const t = setup([{ status: 200, body: { items: "nope" } }]);
    const r = await t.forge.searchIssues(REPO, "x");
    expect(!r.ok && r.error.code).toBe("unavailable");
    const t2 = setup([{ status: 200, body: [{ nonsense: true }] }]);
    const r2 = await t2.forge.listRepositories();
    expect(!r2.ok && r2.error.code).toBe("unavailable");
  });
});

describe("merge commit", () => {
  const read = async (fields: object) => {
    const t = setup([
      {
        status: 200,
        body: {
          number: 9,
          title: "T",
          body: "B",
          state: "open",
          merged_at: null,
          head: { ref: "feature", sha: "abc", repo: { id: 1 } },
          base: { ref: "main", repo: { id: 1 } },
          html_url: "https://github.com/acme/app/pull/9",
          ...fields,
        },
      },
      { status: 200, body: [] },
    ]);
    const r = await t.forge.getPullRequest(REPO, 9);
    if (!r.ok) throw new Error(r.error.code);
    return r.value;
  };

  test("Merged state", async () => {
    const pr = await read({
      state: "closed",
      merged_at: "2026-10-21T07:00:00Z",
      merge_commit_sha: "def",
    });
    expect([pr.state, pr.mergeSha]).toEqual(["merged", "def"]);
  });

  test("Test merge commit is ignored", async () => {
    const pr = await read({ merge_commit_sha: "tmp" });
    expect("mergeSha" in pr).toBe(false);
  });
});
