import { describe, expect, test } from "bun:test";
import { describeGitContract } from "../../testing/git.ts";
import { InMemoryGit } from "./fake.ts";

const URL = "mem://remote";
const AUTH = { username: "u", token: "t" };

function newGit(): InMemoryGit {
  const git = new InMemoryGit();
  git.createRemote(URL, { "README.md": "hi" }, AUTH);
  return git;
}

describeGitContract("InMemoryGit", () => {
  const git = newGit();
  return {
    git,
    remoteUrl: URL,
    auth: AUTH,
    workDir: "/w",
    writeFile: (dir, path, content) => git.writeFile(dir, path, content),
    readFile: (dir, path) => git.readFile(dir, path),
    readExcludes: (dir) => git.readExcludes(dir),
  };
});

async function scenario(git: InMemoryGit) {
  const clone = await git.clone(URL, "/w/c", AUTH);
  const wt = await git.addWorktree("/w/c", { path: "/w/wt", branch: "x", from: "main" });
  await git.writeFile("/w/wt", "a.txt", "a");
  const commit = await git.commitAll("/w/wt", {
    message: "M",
    trailers: [{ key: "K", value: "V" }],
  });
  const read = await git.readCommit("/w/wt", "HEAD");
  return { clone, wt, commit, read };
}

describe("InMemoryGit", () => {
  test("same calls give same results", async () => {
    expect(await scenario(newGit())).toEqual(await scenario(newGit()));
  });

  test("readFile of a missing path is null", async () => {
    const git = newGit();
    await git.clone(URL, "/w/c", AUTH);
    expect(await git.readFile("/w/c", "nope.txt")).toBeNull();
    expect(await git.readFile("/w/c", "README.md")).toBe("hi");
  });

  test("returned values are copies", async () => {
    const git = newGit();
    await git.clone(URL, "/w/c", AUTH);
    const listed = await git.listWorktrees("/w/c");
    if (!listed.ok) throw new Error("list failed");
    (listed.value as unknown[]).length = 0;
    const again = await git.listWorktrees("/w/c");
    expect(again.ok && again.value.length).toBe(1);
  });

  test("push with a wrong token is unauthorized", async () => {
    const git = newGit();
    await git.clone(URL, "/w/c", AUTH);
    const result = await git.push("/w/c", {
      url: URL,
      branch: "main",
      auth: { username: "u", token: "wrong" },
    });
    expect(!result.ok && result.error.code).toBe("unauthorized");
  });

  test("push to an unknown URL is not found", async () => {
    const git = newGit();
    await git.clone(URL, "/w/c", AUTH);
    const result = await git.push("/w/c", { url: "mem://nope", branch: "main", auth: AUTH });
    expect(!result.ok && result.error.code).toBe("not-found");
  });

  test("clone with a wrong token is unauthorized", async () => {
    const git = new InMemoryGit();
    git.createRemote(URL, { "README.md": "hi" }, AUTH);
    const result = await git.clone(URL, "/w/c", { username: "u", token: "wrong" });
    expect(!result.ok && result.error.code).toBe("unauthorized");
  });

  test("merge on a dirty worktree is dirty", async () => {
    const git = newGit();
    await git.clone(URL, "/w/c", AUTH);
    await git.writeFile("/w/c", "local.txt", "x");
    const result = await git.merge("/w/c", "origin/main", { message: "M" });
    expect(!result.ok && result.error.code).toBe("dirty");
  });

  test("fast-forward on a dirty worktree is dirty", async () => {
    const git = newGit();
    await git.clone(URL, "/w/c", AUTH);
    await git.writeFile("/w/c", "local.txt", "x");
    const result = await git.fastForward("/w/c", "origin/main");
    expect(!result.ok && result.error.code).toBe("dirty");
  });

  test("clone into an existing directory is exists", async () => {
    const git = newGit();
    await git.clone(URL, "/w/c", AUTH);
    const result = await git.clone(URL, "/w/c", AUTH);
    expect(!result.ok && result.error.code).toBe("exists");
  });

  test("operations on an unknown directory are not found", async () => {
    const git = newGit();
    const result = await git.status("/w/none");
    expect(!result.ok && result.error.code).toBe("not-found");
  });
});
