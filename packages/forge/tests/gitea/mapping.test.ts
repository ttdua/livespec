import { describe, expect, test } from "bun:test";
import {
  isPullRequestItem,
  toCheckRun,
  toComment,
  toIssue,
  toPullRequest,
  toRepository,
  type GtComment,
  type GtIssue,
  type GtPull,
  type GtRepo,
  type GtStatus,
} from "../../src/gitea/mapping.ts";

const comment: GtComment = {
  id: 12,
  user: { login: "bob" },
  body: "hi",
  created_at: "2026-01-02T03:04:05Z",
};
const issue: GtIssue = {
  number: 3,
  title: "T",
  body: null,
  state: "open",
  labels: [
    { id: 1, name: "a" },
    { id: 2, name: "b" },
  ],
  html_url: "https://git.example:3000/acme/app/issues/3",
};
const pull: GtPull = {
  number: 4,
  title: "P",
  body: "pb",
  state: "closed",
  merged: true,
  head: { label: "feat", ref: "feat", sha: "live", repo: { id: 1 } },
  base: { ref: "main", repo: { id: 1 } },
  html_url: "https://git.example:3000/acme/app/pulls/4",
};
const status = (overrides: Partial<GtStatus>): GtStatus => ({
  context: "ci/build",
  status: "success",
  target_url: "https://ci.example/1",
  ...overrides,
});

describe("toRepository", () => {
  test("maps owner, name, default branch and privacy", () => {
    expect(
      toRepository("git.example:3000", {
        owner: { login: "acme" },
        name: "app",
        default_branch: "main",
        private: true,
        has_issues: true,
        permissions: { push: true, admin: false },
      }),
    ).toEqual({
      repo: { host: "git.example:3000", owner: "acme", name: "app" },
      defaultBranch: "main",
      private: true,
      permissions: { push: true, issues: true },
    });
  });

  test("Permissions are mapped", () => {
    const repo = (name: string, has_issues: boolean, permissions: GtRepo["permissions"]) =>
      toRepository("git.example:3000", {
        owner: { login: "acme" },
        name,
        default_branch: "main",
        private: false,
        has_issues,
        permissions,
      }).permissions;
    expect(repo("api", true, { push: true })).toEqual({ push: true, issues: true });
    expect(repo("wiki", false, { push: true })).toEqual({ push: true, issues: false });
    expect(repo("site", true, { push: false, admin: false, pull: true })).toEqual({
      push: false,
      issues: false,
    });
  });

  test("Missing permissions object", () => {
    expect(
      toRepository("git.example:3000", {
        owner: { login: "acme" },
        name: "app",
        default_branch: "main",
        private: false,
        has_issues: true,
      }).permissions,
    ).toEqual({ push: false, issues: false });
  });
});

describe("toIssue", () => {
  test("maps fields, null body to empty string and label names", () => {
    const mapped = toIssue(issue, []);
    expect(mapped).toEqual({
      number: 3,
      title: "T",
      body: "",
      state: "open",
      labels: ["a", "b"],
      url: "https://git.example:3000/acme/app/issues/3",
      comments: [],
    });
  });

  test("maps closed state and comments", () => {
    const mapped = toIssue({ ...issue, state: "closed" }, [comment]);
    expect(mapped.state).toBe("closed");
    expect(mapped.comments).toEqual([
      {
        id: "12",
        author: "bob",
        body: "hi",
        createdAt: new Date("2026-01-02T03:04:05Z"),
      },
    ]);
  });
});

describe("toComment", () => {
  test("stringifies id and maps a null user and body to empty strings", () => {
    expect(toComment({ ...comment, user: null, body: null })).toEqual({
      id: "12",
      author: "",
      body: "",
      createdAt: new Date("2026-01-02T03:04:05Z"),
    });
  });
});

describe("isPullRequestItem", () => {
  test("is false for null and missing pull_request, true for an object", () => {
    expect(isPullRequestItem({ pull_request: null })).toBe(false);
    expect(isPullRequestItem({})).toBe(false);
    expect(isPullRequestItem({ pull_request: {} })).toBe(true);
  });
});

describe("toPullRequest", () => {
  test("maps refs, head sha and merged state", () => {
    expect(toPullRequest(pull, "abc123", [])).toEqual({
      number: 4,
      title: "P",
      body: "pb",
      head: "feat",
      base: "main",
      headSha: "abc123",
      state: "merged",
      comments: [],
      url: "https://git.example:3000/acme/app/pulls/4",
    });
  });

  test("Pull request from a fork", () => {
    const from = (repo: GtPull["head"]["repo"]) =>
      toPullRequest({ ...pull, head: { ...pull.head, repo } }, "abc123", []).fromFork;
    expect([from({ id: 1 }), from({ id: 2 }), from(null)]).toEqual([undefined, true, true]);
  });

  test("maps open and unmerged closed states", () => {
    const stateOf = (state: string) =>
      toPullRequest({ ...pull, state, merged: false }, "abc123", []).state;
    expect(stateOf("open")).toBe("open");
    expect(stateOf("closed")).toBe("closed");
  });

  test("an empty label leaves the ref as the head", () => {
    const head = { ...pull.head, label: "", ref: "refs/pull/4/head" };
    expect(toPullRequest({ ...pull, head }, "abc123", []).head).toBe("refs/pull/4/head");
  });
});

describe("toCheckRun", () => {
  test("maps statuses to pending, success and failure", () => {
    expect(toCheckRun(status({ status: "pending" })).state).toBe("pending");
    expect(toCheckRun(status({ status: "success" })).state).toBe("success");
    expect(toCheckRun(status({ status: "skipped" })).state).toBe("success");
    expect(toCheckRun(status({ status: "error" })).state).toBe("failure");
    expect(toCheckRun(status({ status: "failure" })).state).toBe("failure");
    expect(toCheckRun(status({ status: "warning" })).state).toBe("failure");
  });

  test("maps context to name and keeps a non-empty target_url", () => {
    expect(toCheckRun(status({}))).toEqual({
      name: "ci/build",
      state: "success",
      url: "https://ci.example/1",
    });
  });

  test("omits url for an empty target_url", () => {
    expect(toCheckRun(status({ target_url: "" }))).toEqual({ name: "ci/build", state: "success" });
  });
});
