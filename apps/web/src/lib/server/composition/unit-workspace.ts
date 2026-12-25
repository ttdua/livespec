import {
  domainError,
  err,
  ok,
  type Async,
  type ChangeId,
  type CommitInfo,
  type DomainError,
  type GitPort,
  type Result,
} from "@livespec/contracts";
import {
  changeBranch,
  changePath,
  unitPath,
  type ChangeRef,
  type RepoWorkspace,
} from "@livespec/repo-git";
import type { UnitWorkspace } from "@livespec/units";
import type { ChangeRefs } from "./change-refs.ts";

export type UnitWorkspaceDeps = {
  readonly refs: ChangeRefs;
  readonly workspace: Pick<
    RepoWorkspace,
    "openUnit" | "mergeUnit" | "removeUnit" | "resolveCommit"
  >;
  readonly git: Pick<GitPort, "status" | "readCommit" | "isAncestor">;
};

type Failed = DomainError<"workspace-failed">;
type Out<T> = Async<T, "workspace-failed">;

const failed = (message: string): Result<never, Failed> =>
  err(domainError("workspace-failed", message));

/** Any refusal of git or the repo workspace, as `workspace-failed` with its message. */
const mapped = <T>(r: Result<T, DomainError<string>>): Result<T, Failed> =>
  r.ok ? r : failed(r.error.message);

/** Resolves the change's worktree reference, or fails the call with `workspace-failed`. */
async function withRef<T>(
  refs: ChangeRefs,
  changeId: ChangeId,
  fn: (ref: ChangeRef) => Out<T>,
): Out<T> {
  const located = await refs(changeId);
  return located === undefined ? failed(`change ${changeId} has no worktree`) : fn(located.ref);
}

/**
 * Non-merge commits after `fromSha` on the first-parent chain of `head`, oldest first;
 * `workspace-failed` when `fromSha` is not on the chain.
 */
async function walkFirstParents(
  git: UnitWorkspaceDeps["git"],
  dir: string,
  fromSha: string,
): Out<readonly CommitInfo[]> {
  const newestFirst: CommitInfo[] = [];
  let sha: string | undefined = "HEAD";
  while (sha !== undefined) {
    const read = await git.readCommit(dir, sha);
    if (!read.ok) return mapped(read);
    const commit = read.value;
    if (commit.sha === fromSha) return ok(newestFirst.toReversed());
    if (commit.parents.length < 2) newestFirst.push(commit);
    sha = commit.parents[0];
  }
  return failed(`commit ${fromSha} is not on the unit's first-parent chain`);
}

/** Unit worktrees, merges and commits through the repo workspace and git, by change id. */
export function unitWorkspaceOf(deps: UnitWorkspaceDeps): UnitWorkspace {
  const { refs, workspace, git } = deps;
  return {
    open: (changeId, unit) =>
      withRef(refs, changeId, async (ref) => {
        const opened = await workspace.openUnit({ ...ref, unit });
        return opened.ok ? ok({ head: opened.value.head }) : mapped(opened);
      }),
    status: (changeId, unit) =>
      withRef(refs, changeId, async (ref) => {
        const dir = unit === undefined ? changePath(ref) : unitPath({ ...ref, unit });
        const status = await git.status(dir);
        return status.ok
          ? ok({ clean: status.value.clean, head: status.value.head })
          : mapped(status);
      }),
    commits: (changeId, unit, fromSha) =>
      withRef(refs, changeId, (ref) => walkFirstParents(git, unitPath({ ...ref, unit }), fromSha)),
    merge: (changeId, unit) =>
      withRef(refs, changeId, async (ref) => {
        const merged = await workspace.mergeUnit({ ...ref, unit });
        if (merged.ok) return ok({ sha: merged.value.sha });
        if (merged.error.code !== "conflict") return mapped(merged);
        const paths = merged.error.details?.["paths"];
        return ok({ conflict: Array.isArray(paths) ? paths.map(String) : [] });
      }),
    isAncestor: (changeId, sha) =>
      withRef(refs, changeId, async (ref) =>
        mapped(await git.isAncestor(changePath(ref), sha, "HEAD")),
      ),
    remove: async (changeId, unit) => {
      const located = await refs(changeId);
      if (located === undefined) return;
      const removed = await workspace.removeUnit({ ...located.ref, unit });
      if (!removed.ok) throw new Error(`removeUnit failed: ${removed.error.code}`);
    },
    changeHead: (changeId) =>
      withRef(refs, changeId, async (ref) =>
        mapped(await workspace.resolveCommit(ref, changeBranch(ref.change))),
      ),
  };
}
