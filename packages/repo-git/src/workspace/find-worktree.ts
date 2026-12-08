import {
  ok,
  type Async,
  type GitErrorCode,
  type GitPort,
  type WorktreeInfo,
} from "@livespec/contracts";

const WORKTREES = "/.worktrees/";

/** Match by branch and worktree folder suffix, never by absolute path. */
export async function findWorktree(
  git: GitPort,
  clone: string,
  target: { readonly path: string; readonly branch: string },
): Async<WorktreeInfo | null, GitErrorCode> {
  const listed = await git.listWorktrees(clone);
  if (!listed.ok) return listed;
  const suffix = target.path.slice(target.path.lastIndexOf(WORKTREES));
  const hit = listed.value.find((w) => w.branch === target.branch && w.path.endsWith(suffix));
  return ok(hit ?? null);
}
