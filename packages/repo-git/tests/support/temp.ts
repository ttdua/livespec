import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const created: string[] = [];

/** Canonical temporary directory, removed by `cleanupTemp`. */
export function makeTemp(prefix = "repo-git-"): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  created.push(dir);
  return dir;
}

export function cleanupTemp(): void {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
}

/** Environment that ignores user and system git config and fixes the identity. */
export function isolatedGitEnv(home: string): Record<string, string> {
  return {
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    HOME: home,
    GIT_AUTHOR_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "Test",
    GIT_COMMITTER_EMAIL: "test@example.com",
  };
}

/** Copy of `env` without `GIT_*` keys (a git hook exports GIT_DIR and friends) and undefined values. */
export function withoutGitEnv(env: Record<string, string | undefined>): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (value !== undefined && !key.startsWith("GIT_")) clean[key] = value;
  }
  return clean;
}

/** Run git synchronously in tests; throws on a non-zero exit. */
export function gitSync(cwd: string, env: Record<string, string>, ...args: string[]): string {
  const proc = Bun.spawnSync(["git", ...args], {
    cwd,
    env: { ...withoutGitEnv(process.env), ...env },
  });
  if (proc.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${proc.stderr.toString()}`);
  }
  return proc.stdout.toString();
}

/** Bare repository `<root>/remote.git` with `README.md` on `main`; returns its path. */
export function seedBareRemote(root: string, env: Record<string, string>): string {
  const bare = join(root, "remote.git");
  const seed = join(root, "seed");
  mkdirSync(seed);
  gitSync(root, env, "init", "--bare", "--initial-branch=main", bare);
  gitSync(seed, env, "init", "--initial-branch=main");
  writeFileSync(join(seed, "README.md"), "# seed\n");
  gitSync(seed, env, "add", "-A");
  gitSync(seed, env, "commit", "-m", "seed");
  gitSync(seed, env, "push", bare, "main");
  return bare;
}
