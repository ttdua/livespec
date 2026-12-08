import { describe, expect, test } from "bun:test";
import {
  isPullRequestItem,
  summarise,
  toCheckRuns,
  toComment,
  toIssue,
  toPullRequest,
  toRepository,
  type GhCheckRun,
  type GhComment,
  type GhIssue,
  type GhPull,
  type GhStatus,
} from "./mapping.ts";

const comment: GhComment = {
  id: 7,
  user: { login: "bob" },
  body: "hi",
  created_at: "2026-01-02T03:04:05Z",
};
const issue: GhIssue = {
  number: 3,
  title: "T",
  body: null,
  state: "open",
  labels: ["a", { name: "b" }],
  html_url: "https://github.com/acme/app/issues/3",
};
const pull: GhPull = {
  number: 4,
  title: "P",
  body: "b",
  state: "closed",
  merged_at: null,
  head: { ref: "feat", sha: "abc" },
  base: { ref: "main" },
  html_url: "https://github.com/acme/app/pull/4",
};
const run = (status: string, conclusion: string | null): GhCheckRun => ({
  name: "ci",
  status,
  conclusion,
  html_url: "https://x/run",
});
const status = (state: string): GhStatus => ({ context: "ctx", state, target_url: "https://x/s" });

describe("github mapping", () => {
  test("toRepository", () => {
    expect(
      toRepository("github.com", {
        owner: { login: "acme" },
        name: "app",
        default_branch: "main",
        private: true,
      }),
    ).toEqual({
      repo: { host: "github.com", owner: "acme", name: "app" },
      defaultBranch: "main",
      private: true,
    });
  });

  test("toComment", () => {
    expect(toComment(comment)).toEqual({
      id: "7",
      author: "bob",
      body: "hi",
      createdAt: new Date("2026-01-02T03:04:05Z"),
    });
  });

  test("toIssue", () => {
    expect(toIssue(issue, [comment])).toEqual({
      number: 3,
      title: "T",
      body: "",
      state: "open",
      labels: ["a", "b"],
      url: "https://github.com/acme/app/issues/3",
      comments: [toComment(comment)],
    });
  });

  test("isPullRequestItem", () => {
    expect(isPullRequestItem({ pull_request: {} })).toBe(true);
    expect(isPullRequestItem({})).toBe(false);
    expect(isPullRequestItem({ pull_request: null })).toBe(false);
  });

  test("toPullRequest state", () => {
    const pr = toPullRequest(pull, []);
    expect(pr).toMatchObject({ head: "feat", base: "main", headSha: "abc", state: "closed" });
    expect(toPullRequest({ ...pull, merged_at: "2026-01-01T00:00:00Z" }, []).state).toBe("merged");
    expect(toPullRequest({ ...pull, state: "open" }, []).state).toBe("open");
  });

  test("check runs", () => {
    const state = (s: string, c: string | null) => toCheckRuns([run(s, c)], [])[0]?.state;
    for (const c of ["success", "neutral", "skipped"])
      expect(state("completed", c)).toBe("success");
    for (const s of ["in_progress", "queued"]) expect(state(s, null)).toBe("pending");
    for (const c of [
      "failure",
      "timed_out",
      "cancelled",
      "action_required",
      "startup_failure",
      "stale",
    ])
      expect(state("completed", c)).toBe("failure");
  });

  test("statuses", () => {
    const states = ["pending", "success", "failure", "error"].map(
      (s) => toCheckRuns([], [status(s)])[0]?.state,
    );
    expect(states).toEqual(["pending", "success", "failure", "failure"]);
    expect(toCheckRuns([run("completed", "success")], [status("success")])).toEqual([
      { name: "ci", state: "success", url: "https://x/run" },
      { name: "ctx", state: "success", url: "https://x/s" },
    ]);
  });

  test("summarise", () => {
    expect(summarise([])).toEqual({ state: "none", checks: [] });
    expect(
      summarise(toCheckRuns([run("completed", "success"), run("in_progress", null)], [])).state,
    ).toBe("pending");
    expect(summarise(toCheckRuns([run("completed", "success")], [status("error")])).state).toBe(
      "failure",
    );
    expect(
      summarise(toCheckRuns([run("completed", "failure"), run("in_progress", null)], [])).state,
    ).toBe("failure");
    expect(summarise(toCheckRuns([run("completed", "skipped")], [])).state).toBe("success");
  });
});
