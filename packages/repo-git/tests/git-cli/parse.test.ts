import { describe, expect, test } from "bun:test";
import { parseCommit, parseStatus, parseWorktrees } from "../../src/git-cli/parse.ts";

describe("parseWorktrees", () => {
  test("reads branch and detached entries", () => {
    const text = [
      "worktree /r",
      "HEAD aaa",
      "branch refs/heads/main",
      "",
      "worktree /w/x",
      "HEAD bbb",
      "branch refs/heads/livespec/x",
      "",
      "worktree /w/d",
      "HEAD ccc",
      "detached",
      "",
    ].join("\n");
    expect(parseWorktrees(text)).toEqual([
      { path: "/r", branch: "main", head: "aaa" },
      { path: "/w/x", branch: "livespec/x", head: "bbb" },
      { path: "/w/d", branch: null, head: "ccc" },
    ]);
  });

  test("empty output has no worktrees", () => {
    expect(parseWorktrees("")).toEqual([]);
  });
});

describe("parseStatus", () => {
  test("clean branch", () => {
    expect(parseStatus("## main...origin/main\0")).toEqual({ branch: "main", changed: [] });
  });

  test("lists changed and untracked paths, skipping rename origins", () => {
    const text = "## x\0 M a.txt\0?? dir/b.txt\0R  new.txt\0old.txt\0";
    expect(parseStatus(text)).toEqual({
      branch: "x",
      changed: ["a.txt", "dir/b.txt", "new.txt"],
    });
  });

  test("detached head has no branch", () => {
    expect(parseStatus("## HEAD (no branch)\0")).toEqual({ branch: null, changed: [] });
  });

  test("branch without upstream", () => {
    expect(parseStatus("## livespec/x\0")).toEqual({ branch: "livespec/x", changed: [] });
  });
});

describe("parseCommit", () => {
  const sha = "a".repeat(40);
  const parent = "b".repeat(40);

  test("splits message and trailers", () => {
    const text = `${sha}\0${parent}\0M\n\nLivespec-Unit: c/u\n\0Livespec-Unit: c/u\n\n`;
    expect(parseCommit(text)).toEqual({
      sha,
      parents: [parent],
      message: "M",
      trailers: [{ key: "Livespec-Unit", value: "c/u" }],
    });
  });

  test("commit without trailers or parents", () => {
    const text = `${sha}\0\0Subject\n\nBody line\n\0\n`;
    expect(parseCommit(text)).toEqual({
      sha,
      parents: [],
      message: "Subject\n\nBody line",
      trailers: [],
    });
  });

  test("merge commit has two parents", () => {
    const text = `${sha}\0${parent} ${parent}\0merge\n\0\n`;
    expect(parseCommit(text)?.parents).toEqual([parent, parent]);
  });

  test("malformed output is rejected", () => {
    expect(parseCommit("nope")).toBeNull();
  });
});
