import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gitSync, isolatedGitEnv, makeTemp } from "./temp.ts";

/**
 * Why tests about hooks defined in config files cannot pass with the git of this machine, or
 * `null`. Git 2.54 and 2.55 are probed, because some of them ignore `hook.<event>.enabled`.
 */
export function configHooksSkipReason(): string | null {
  const version = Bun.spawnSync(["git", "--version"]).stdout.toString();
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
