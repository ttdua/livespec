import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { domainError, err, ok } from "@livespec/contracts";
import type { GitExec, GitResult } from "./exec.ts";
import { canonicalPath } from "./paths.ts";

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Canonical `dir` if it is itself the top level of a repository or worktree.
 * A folder nested in another repository is `not-found`, not the outer one.
 */
export async function repositoryRoot(exec: GitExec, dir: string): Promise<GitResult<string>> {
  const canonical = await canonicalPath(dir);
  if (!(await isDirectory(canonical)))
    return err(domainError("not-found", `no such directory: ${dir}`));
  const top = await exec.raw(["rev-parse", "--show-toplevel"], { cwd: canonical });
  if (!top.ok) return top;
  if (top.value.code !== 0 || (await canonicalPath(top.value.stdout.trim())) !== canonical) {
    return err(domainError("not-found", `not a git repository: ${dir}`));
  }
  return ok(canonical);
}

/** Absolute git folder that the clone and all its worktrees share, for the top level `root` of one of them. */
export async function commonGitDir(exec: GitExec, root: string): Promise<GitResult<string>> {
  const common = await exec.run(["rev-parse", "--git-common-dir"], { cwd: root });
  return common.ok ? ok(resolve(root, common.value.stdout.trim())) : common;
}
