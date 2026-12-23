import { createHash } from "node:crypto";
import { afterAll, expect, test } from "bun:test";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { requirePreparedWebBuild } from "../support/web-binary.ts";
import { ROOT } from "./helpers";

const created: string[] = [];
afterAll(() => {
  for (const dir of created) rmSync(dir, { recursive: true, force: true });
});

function withoutGit(env: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined && !entry[0].startsWith("GIT_"),
    ),
  );
}

function git(cwd: string, ...args: string[]): string {
  const proc = Bun.spawnSync(["git", "-c", "commit.gpgsign=false", ...args], {
    cwd,
    env: {
      ...withoutGit(process.env),
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_AUTHOR_NAME: "Canary",
      GIT_AUTHOR_EMAIL: "canary@example.com",
      GIT_COMMITTER_NAME: "Canary",
      GIT_COMMITTER_EMAIL: "canary@example.com",
    },
  });
  if (proc.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${proc.stderr.toString()}`);
  return proc.stdout.toString();
}

/** Hash of every working-tree file outside `.git`, keyed by relative path. */
function workTreeHashes(dir: string): Record<string, string> {
  const hashes: Record<string, string> = {};
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);
    const rel = relative(dir, path);
    if (!entry.isFile() || rel === ".git" || rel.startsWith(".git/")) continue;
    hashes[rel] = createHash("sha256").update(readFileSync(path)).digest("hex");
  }
  return hashes;
}

function snapshot(dir: string) {
  return {
    config: readFileSync(join(dir, ".git/config"), "utf8"),
    refs: git(dir, "for-each-ref"),
    index: createHash("sha256")
      .update(readFileSync(join(dir, ".git/index")))
      .digest("hex"),
    files: git(dir, "ls-files"),
    head: readFileSync(join(dir, ".git/HEAD"), "utf8"),
    tree: workTreeHashes(dir),
  };
}

test("test tasks leave the hook's repository alone", () => {
  requirePreparedWebBuild();
  const canary = realpathSync(mkdtempSync(join(tmpdir(), "hook-canary-")));
  created.push(canary);
  git(canary, "init", "--initial-branch=main");
  writeFileSync(join(canary, "a.txt"), "a\n");
  git(canary, "add", "-A");
  git(canary, "commit", "-m", "init");
  const before = snapshot(canary);

  const proc = Bun.spawnSync(
    ["task", "test:unit", "--", "packages/repo-git/tests/git-cli.test.ts"],
    {
      cwd: ROOT,
      env: {
        ...process.env,
        GIT_DIR: join(canary, ".git"),
        GIT_INDEX_FILE: join(canary, ".git/index"),
        GIT_WORK_TREE: canary,
        LIVESPEC_TEST_WORKERS: "1",
      },
    },
  );
  expect({ code: proc.exitCode, err: proc.exitCode === 0 ? "" : proc.stderr.toString() }).toEqual({
    code: 0,
    err: "",
  });
  expect(snapshot(canary)).toEqual(before);
  // timeout: runs one git test file through `task test:unit` (dependency check, then bun test).
}, 120_000);
