import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GitExec, type ExecOptions } from "../../src/git-cli/exec.ts";
import { cleanupTemp, gitSync, isolatedGitEnv, makeTemp } from "../support/temp.ts";

afterEach(cleanupTemp);

/** A repository, and a home whose git config names a program that leaves a mark when run. */
function hostileHome() {
  const root = makeTemp();
  const repo = join(root, "repo");
  const mark = join(root, "ran");
  const program = join(root, "fsmonitor.sh");
  writeFileSync(program, `#!/bin/sh\necho ran > '${mark}'\n`);
  chmodSync(program, 0o755);
  gitSync(root, isolatedGitEnv(root), "init", "-q", repo);
  writeFileSync(join(root, ".gitconfig"), `[core]\n\tfsmonitor = ${program}\n`);
  return { home: root, repo, mark, program };
}

type Hostile = ReturnType<typeof hostileHome>;

const callerConfig = (program: string) => ({
  GIT_CONFIG_COUNT: "2",
  GIT_CONFIG_KEY_0: "core.fsmonitor",
  GIT_CONFIG_VALUE_0: program,
  GIT_CONFIG_KEY_1: "livespec.kept",
  GIT_CONFIG_VALUE_1: "yes",
});

async function status(s: Hostile, env: Record<string, string>, opts: ExecOptions = {}) {
  const result = await new GitExec({ env: { HOME: s.home, ...env } }).run(["status"], {
    ...opts,
    cwd: s.repo,
  });
  expect(result.ok).toBe(true);
}

describe("GitExec and core.fsmonitor", () => {
  test("status does not run the program named in the home git config", async () => {
    const s = hostileHome();
    await status(s, {});
    expect(existsSync(s.mark)).toBe(false);
  });

  test("a command with credentials does not run it either", async () => {
    const s = hostileHome();
    await status(s, {}, { auth: { username: "u", token: "t" } });
    expect(existsSync(s.mark)).toBe(false);
  });

  test("config passed by the caller is kept and cannot turn it back on", async () => {
    const s = hostileHome();
    const env = { HOME: s.home, ...callerConfig(s.program) };
    const read = await new GitExec({ env }).run(["config", "--get", "livespec.kept"], {
      cwd: s.repo,
    });
    expect(read.ok && read.value.stdout.trim()).toBe("yes");
    await status(s, callerConfig(s.program));
    expect(existsSync(s.mark)).toBe(false);
  });
});
