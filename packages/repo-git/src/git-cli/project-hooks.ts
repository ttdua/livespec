import { join, resolve } from "node:path";
import { err, ok } from "@livespec/contracts";
import type { GitExec, GitResult } from "./exec.ts";
import { commonGitDir } from "./repo.ts";
import { NO_HOOKS } from "./runner.ts";

/**
 * Absolute folder of the project's own hooks for a command that runs in `root`, the top level of a
 * clone or worktree: the `core.hooksPath` of the clone's configuration, else the `hooks` folder of
 * its git data. A relative `core.hooksPath` starts at `checkout`, the top level of the checkout the
 * hooks run in; an empty one names no hooks. User and system configuration are not read. The folder
 * may be missing.
 */
export async function projectHooksPath(
  exec: GitExec,
  root: string,
  checkout = root,
): Promise<GitResult<string>> {
  const args = ["config", "--local", "--type=path", "--get", "core.hooksPath"];
  const configured = await exec.raw(args, { cwd: root });
  if (!configured.ok) return configured;
  const { code, stdout } = configured.value;
  if (code === 0) {
    const path = stdout.replace(/\n$/, "");
    return ok(path === "" ? NO_HOOKS : resolve(checkout, path));
  }
  const isUnset = code === 1;
  if (!isUnset) return err(exec.failure(args, configured.value));
  const common = await commonGitDir(exec, root);
  return common.ok ? ok(join(common.value, "hooks")) : common;
}
