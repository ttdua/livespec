import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitSync, isolatedGitEnv, makeTemp } from "./temp.ts";

const installedGitVersion = () => Bun.spawnSync(["git", "--version"]).stdout.toString();

/**
 * Why tests about hooks defined in config files cannot pass with the git of this machine, or
 * `null`. Git before 2.54 does not read `[hook]` sections. Git 2.54 and 2.55 are probed, because
 * some of them ignore `hook.<event>.enabled`.
 */
export function configHooksSkipReason(version = installedGitVersion()): string | null {
  if (/ (1\.\d+|2\.([0-9]|[1-4]\d|5[0-3]))\./.test(version)) {
    return "this git does not read [hook] sections";
  }
  if (!/ 2\.5[45]\./.test(version)) return null;
  const root = makeTemp("repo-git-probe-");
  const home = join(root, "home");
  const repo = join(root, "repo");
  const mark = join(root, "ran");
  mkdirSync(home);
  mkdirSync(repo);
  const env = isolatedGitEnv(home);
  writeFileSync(
    join(home, "config"),
    `[hook "probe"]\n\tevent = pre-commit\n\tcommand = echo ran > '${mark}'\n`,
  );
  const probeEnv = {
    ...env,
    GIT_CONFIG_GLOBAL: join(home, "config"),
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "hook.pre-commit.enabled",
    GIT_CONFIG_VALUE_0: "false",
  };
  gitSync(repo, env, "init", "-q");
  gitSync(repo, probeEnv, "commit", "-q", "--allow-empty", "-m", "probe");
  const honoured = !existsSync(mark);
  rmSync(root, { recursive: true, force: true });
  return honoured ? null : "this git ignores hook.<event>.enabled";
}
