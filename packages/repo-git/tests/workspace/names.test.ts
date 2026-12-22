import { describe, expect, test } from "bun:test";
import {
  changePath,
  checkUrl,
  clonePath,
  isName,
  isOwnerOrRepo,
  isPushBranch,
  isVerifyId,
  sameRepository,
  unitPath,
  verifyBaseBranch,
  verifyBasePath,
} from "../../src/workspace/names.ts";

describe("isName", () => {
  test.each(["add-login", "a".repeat(41), "a1-b2"])("valid %s", (name) => {
    expect(isName(name)).toBe(true);
  });
  test.each(["Add_Login", "add--login", "a".repeat(42), "", "-a", "a-"])("invalid %s", (name) => {
    expect(isName(name)).toBe(false);
  });
});

describe("isOwnerOrRepo", () => {
  test.each(["acme", "app.js", "A_b-c"])("valid %s", (name) => {
    expect(isOwnerOrRepo(name)).toBe(true);
  });
  test.each(["..", "a/b", "app.git", ".x", "", "a b"])("invalid %s", (name) => {
    expect(isOwnerOrRepo(name)).toBe(false);
  });
});

describe("checkUrl", () => {
  const schemes = ["https:"];
  test("plain https url is ok", () => {
    expect(checkUrl("https://host/acme/app.git", schemes).ok).toBe(true);
  });
  test.each([
    "https://user:token@host/acme/app.git",
    "https://user@host/acme/app.git",
    "ssh://host/acme/app.git",
    "file:///srv/acme/app.git",
    "not a url",
  ])("refuses %s", (url) => {
    const result = checkUrl(url, schemes);
    expect(!result.ok && result.error.code).toBe("invalid-name");
    expect(!result.ok && result.error.message).not.toContain("token");
  });
});

describe("sameRepository", () => {
  test("ignores credentials, trailing slash, .git and host case", () => {
    expect(sameRepository("https://u:t@Host/acme/app.git/", "https://host/acme/app")).toBe(true);
  });
  test("different repository", () => {
    expect(sameRepository("https://host/acme/app", "https://host/acme/other")).toBe(false);
  });
});

describe("isPushBranch", () => {
  test.each(["livespec/add-login", "livespec/add-login--form"])("accepts %s", (b) => {
    expect(isPushBranch(b)).toBe(true);
  });
  test.each([
    "main",
    "livespec/x:main",
    "livespec/../main",
    "livespec/x main",
    "livespec/a--b--c",
    "livespec/",
    "livespec/A",
  ])("refuses %s", (b) => {
    expect(isPushBranch(b)).toBe(false);
  });
});

describe("paths", () => {
  const ref = { root: "/p", owner: "acme", repo: "app" };
  test("clone, change and unit paths", () => {
    expect(clonePath(ref)).toBe("/p/acme/app");
    expect(clonePath({ ...ref, root: "/p/" })).toBe("/p/acme/app");
    expect(changePath({ ...ref, change: "c" })).toBe("/p/acme/app/.worktrees/c");
    expect(unitPath({ ...ref, change: "c", unit: "u" })).toBe("/p/acme/app/.worktrees/c--u");
  });
});

describe("verify base helpers", () => {
  const repo = { root: "/p", owner: "acme", repo: "app" };
  test("path and branch", () => {
    expect(verifyBasePath(repo, "r1")).toBe("/p/acme/app/.worktrees/.verify-r1");
    expect(verifyBaseBranch("r1")).toBe("livespec-verify/r1");
  });
  test("id validation", () => {
    expect(isVerifyId("r1")).toBe(true);
    expect(isVerifyId("../x")).toBe(false);
    expect(isVerifyId("")).toBe(false);
  });
  test("verify branches are never push branches", () => {
    expect(isPushBranch("livespec-verify/r1")).toBe(false);
  });
});
