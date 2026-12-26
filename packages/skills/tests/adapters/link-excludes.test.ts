import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { noopLogger } from "@livespec/contracts/fakes";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { domainError, err } from "@livespec/contracts";
import { bunCommandRunner, GitCli } from "@livespec/repo-git";
import { gitLinkExcludes } from "../../src/adapters/link-excludes.ts";

const identity = {
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};
const run = async (cwd: string, ...args: string[]) => {
  const r = await bunCommandRunner(args, { cwd, env: identity, timeoutMs: 30_000 });
  if (r.code !== 0) throw new Error(r.stderr);
};

let root: string;
afterAll(() => rm(root, { recursive: true, force: true }));
let repo: string;
let wt: string;
const git = new GitCli({ logger: noopLogger, env: identity });

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "skills-excl-"));
  repo = join(root, "repo");
  wt = join(root, "wt");
  await mkdir(repo);
  await run(repo, "init", "-q", "-b", "main");
  await writeFile(join(repo, "f"), "1");
  await run(repo, "add", ".");
  await run(repo, "commit", "-q", "-m", "one");
  const r = await git.addWorktree(repo, { path: wt, branch: "work", from: "main" });
  if (!r.ok) throw new Error(r.error.message);
});

describe("gitLinkExcludes", () => {
  test("excluded link paths leave the worktree clean", async () => {
    await mkdir(join(wt, ".agents/skills/a"), { recursive: true });
    await writeFile(join(wt, ".agents/skills/a/SKILL.md"), "x");
    const before = await git.status(wt);
    expect(before.ok && before.value.clean).toBe(false);
    const added = await gitLinkExcludes(git).add(wt, ["/.agents/skills/a"]);
    expect(added.ok).toBe(true);
    const after = await git.status(wt);
    expect(after.ok && after.value.clean).toBe(true);
  });

  test("a git error maps to failed", async () => {
    const failing = { addExcludes: async () => err(domainError("not-found", "gone")) };
    const r = await gitLinkExcludes(failing).add(wt, ["/x"]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("failed");
  });
});
