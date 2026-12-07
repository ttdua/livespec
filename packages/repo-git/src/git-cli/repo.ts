import { realpathSync } from "node:fs";
import { stat } from "node:fs/promises";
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
  if (top.value.code !== 0 || realpathSync(top.value.stdout.trim()) !== canonical) {
    return err(domainError("not-found", `not a git repository: ${dir}`));
  }
  return ok(canonical);
}
