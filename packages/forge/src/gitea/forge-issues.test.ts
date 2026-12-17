import { nth } from "../../test/support/lookup.ts";
import { describe, expect, test } from "bun:test";
import { pages, REPO, setup, urlOf } from "./forge-test-kit.ts";

const issue = (number: number, extra: object = {}) => ({
  number,
  title: `t${number}`,
  body: "b",
  state: "open",
  labels: [{ id: 1, name: "bug" }],
  html_url: `https://git.example:3000/acme/app/issues/${number}`,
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
});

describe("Gitea issue reads", () => {
  test("listRepositories merges pages with the connection host", async () => {
    const t = setup(pages(2, (p) => [repoJson(`r${p}`)]));
    const r = await t.forge.listRepositories();
    expect(r.ok && r.value.map((x) => [x.repo.host, x.repo.name])).toEqual([
      ["git.example:3000", "r1"],
      ["git.example:3000", "r2"],
    ]);
    expect(urlOf(nth(t.requests, 0).url).pathname).toBe("/api/v1/user/repos");
  });

  test("listRepositories truncates at ten pages", async () => {
    const t = setup(pages(11, (p) => [repoJson(`r${p}`)]));
    const r = await t.forge.listRepositories();
    expect(r.ok && r.value.length).toBe(10);
    expect(t.requests).toHaveLength(10);
  });

  test("listOpenIssues drops pull requests and keeps a port in the base URL", async () => {
    const t = setup([{ status: 200, body: [issue(1), issue(2, { pull_request: {} })] }]);
    const r = await t.forge.listOpenIssues(REPO);
    expect(r.ok && r.value.map((i) => i.number)).toEqual([1]);
    const u = urlOf(nth(t.requests, 0).url);
    expect(u.origin + u.pathname).toBe("https://git.example:3000/api/v1/repos/acme/app/issues");
    expect(Object.fromEntries(u.searchParams)).toEqual({
      state: "open",
      type: "issues",
      limit: "50",
      page: "1",
    });
  });

  test("open items keep pull requests", async () => {
    const t = setup([{ status: 200, body: [issue(1), issue(2, { pull_request: {} })] }]);
    const r = await t.forge.listOpenItems(REPO);
    expect(r.ok && r.value.map((i) => [i.number, i.kind])).toEqual([
      [1, "issue"],
      [2, "pull-request"],
    ]);
  });

  test("items search is one request", async () => {
    const t = setup([
      {
        status: 200,
        body: [issue(1), issue(2, { state: "closed", pull_request: { merged: true } })],
      },
    ]);
    const r = await t.forge.searchItems(REPO, "login");
    expect(r.ok && r.value.map((i) => [i.number, i.kind, i.state])).toEqual([
      [1, "issue", "open"],
      [2, "pull-request", "merged"],
    ]);
    expect(t.requests).toHaveLength(1);
    const u = urlOf(nth(t.requests, 0).url);
    expect(u.pathname).toBe("/api/v1/repos/acme/app/issues");
    expect(u.searchParams.get("q")).toBe("login");
    expect(u.searchParams.get("state")).toBe("all");
    expect(u.searchParams.get("limit")).toBe("50");
    expect(u.searchParams.has("type")).toBe(false);
  });

  test("searchIssues sends one request", async () => {
    const t = setup([
      {
        status: 200,
        body: [issue(1)],
        headers: { link: '<https://x/p?page=2>; rel="next"' },
      },
    ]);
    const r = await t.forge.searchIssues(REPO, "login");
    expect(r.ok && r.value.map((i) => i.number)).toEqual([1]);
    expect(t.requests).toHaveLength(1);
    const u = urlOf(nth(t.requests, 0).url);
    expect(u.pathname).toBe("/api/v1/repos/acme/app/issues");
    expect(u.searchParams.get("q")).toBe("login");
    expect(u.searchParams.get("state")).toBe("all");
    expect(u.searchParams.get("type")).toBe("issues");
    expect(u.searchParams.get("limit")).toBe("50");
  });

  test("getIssue reads the issue and one comments request", async () => {
    const t = setup([
      { status: 200, body: issue(7) },
      { status: 200, body: [comment(1), comment(2)] },
    ]);
    const r = await t.forge.getIssue(REPO, 7);
    expect(r.ok && r.value.comments.map((c) => c.id)).toEqual(["1", "2"]);
    expect(r.ok && r.value.labels).toEqual(["bug"]);
    expect(t.requests).toHaveLength(2);
    expect(urlOf(nth(t.requests, 1).url).pathname).toBe("/api/v1/repos/acme/app/issues/7/comments");
  });

  test("getIssue of a pull request is not-found", async () => {
    const t = setup([{ status: 200, body: issue(7, { pull_request: {} }) }]);
    const r = await t.forge.getIssue(REPO, 7);
    expect(!r.ok && r.error.code).toBe("not-found");
  });

  test("getIssue 404 is not-found and the span records it", async () => {
    const t = setup([{ status: 404, body: { message: "nope" } }]);
    const r = await t.forge.getIssue(REPO, 7);
    expect(!r.ok && r.error.code).toBe("not-found");
    expect(t.tracer.spans).toEqual([
      {
        name: "forge.gitea.getIssue",
        attributes: {
          "forge.host": "git.example:3000",
          "forge.repo": "acme/app",
          "error.code": "not-found",
        },
      },
    ]);
  });

  test("a malformed answer is unavailable", async () => {
    const t = setup([{ status: 200, body: [{ nonsense: true }] }]);
    const r = await t.forge.listRepositories();
    expect(!r.ok && r.error.code).toBe("unavailable");
  });
});
