import type { Async } from "../../kernel/result.ts";

export type GitErrorCode =
  | "not-found"
  | "exists"
  | "dirty"
  | "conflict"
  | "not-fast-forward"
  | "rejected"
  | "nothing-to-commit"
  | "unauthorized"
  | "failed";

/** Per-call credentials; never persisted in the repository config. */
export type GitAuth = { readonly username: string; readonly token: string };

export type WorktreeInfo = {
  readonly path: string;
  readonly branch: string | null;
  readonly head: string;
};

export type GitStatus = {
  readonly branch: string | null;
  readonly head: string;
  readonly clean: boolean;
  readonly changed: readonly string[];
  /**
   * A submodule is initialised in this worktree, or was and its repository is still there. Removing
   * the worktree deletes that repository with every commit that was not pushed.
   */
  readonly hasSubmodules?: true;
};

export type Trailer = { readonly key: string; readonly value: string };

export type CommitInfo = {
  readonly sha: string;
  /** Message without the trailer block. */
  readonly message: string;
  readonly trailers: readonly Trailer[];
  readonly parents: readonly string[];
};

export type MergeOutcome = { readonly sha: string };

/** A file of a working tree: `path` is relative to the worktree root, `/`-separated. */
export type WorkingFile = { readonly path: string; readonly content: string };

/** One clone progress report; `percent` is an integer 0..100 within its phase. */
export type CloneProgress = {
  readonly phase: "counting" | "receiving" | "resolving";
  readonly percent: number;
};

export type CloneOptions = {
  /** Abort the clone: fails with `failed` and `details: { cancelled: true }`, leaving no directory. */
  readonly signal?: AbortSignal;
  readonly onProgress?: (p: CloneProgress) => void;
};

type G<T> = Async<T, GitErrorCode>;

/**
 * Local git repositories and worktrees. `dir` is a clone or one of its
 * worktrees; remote-tracking refs are `origin/<branch>`.
 * Adapters: git CLI; fake: `InMemoryGit`.
 */
export interface GitPort {
  clone(url: string, dir: string, auth?: GitAuth, opts?: CloneOptions): G<void>;
  getConfig(repoDir: string, key: string): G<string | null>;
  setConfig(repoDir: string, key: string, value: string): G<void>;
  /** Append patterns to the local exclude file (`.git/info/exclude`). */
  addExcludes(repoDir: string, patterns: readonly string[]): G<void>;
  fetch(repoDir: string, auth?: GitAuth): G<void>;
  /** Add a worktree at `path` on the new branch `branch` cut from `from`. */
  addWorktree(
    repoDir: string,
    opts: { readonly path: string; readonly branch: string; readonly from: string },
  ): G<WorktreeInfo>;
  listWorktrees(repoDir: string): G<readonly WorktreeInfo[]>;
  /**
   * Without `force`, a worktree with uncommitted changes, an initialised submodule or a status that
   * cannot be read is refused with `dirty`. A locked worktree is refused with `dirty`, also with
   * `force`.
   */
  removeWorktree(repoDir: string, path: string, opts?: { readonly force?: boolean }): G<void>;
  /** Force-delete a local branch; refuses a branch checked out in a worktree. */
  deleteBranch(repoDir: string, branch: string): G<void>;
  /** Submodule changes count as the project's `ignore` settings say. */
  status(dir: string): G<GitStatus>;
  commitAll(
    dir: string,
    opts: { readonly message: string; readonly trailers?: readonly Trailer[] },
  ): G<CommitInfo>;
  readCommit(dir: string, ref: string): G<CommitInfo>;
  resolveRef(dir: string, ref: string): G<string>;
  /**
   * Paths that differ between the commit at `ref` and its first parent; every
   * path of a commit without a parent. A rename lists both paths. Sorted by
   * code point. An unknown ref is `not-found`.
   */
  changedPaths(dir: string, ref: string): G<readonly string[]>;
  isAncestor(dir: string, ancestor: string, descendant: string): G<boolean>;
  /**
   * Whether `commit`, the last commit of a merge, holds the work of `head`, however it was merged:
   * merge commit, squash, rebase or fast-forward. It does when `head` is an ancestor of it, or when
   * merging `head` again where `commit` was merged gives its files; a conflict or a head without a
   * common commit is `false`. Attributes and merge drivers do not count, so a merge that used them
   * can be `false`. A commit without a parent holds the work of a head with the same files. After a
   * rebase whose commits match none of `head` by patch or authorship, a later commit of `head` that
   * only undoes earlier work may not be seen. `not-found` only when one of the two is unknown; every other failure, also of
   * a missing repository, is `failed`.
   */
  containsWork(dir: string, commit: string, head: string): G<boolean>;
  /** Best common ancestor of commits `a` and `b`; `not-found` when they have none or one is unknown. */
  mergeBase(dir: string, a: string, b: string): G<string>;
  /**
   * Size of the diff from commit `from` to commit `to`: changed files, a rename
   * counting as two, and added plus deleted lines, a binary file counting none.
   * `not-found` when a commit is unknown.
   */
  diffStat(
    dir: string,
    from: string,
    to: string,
  ): G<{ readonly files: number; readonly lines: number }>;
  /**
   * Merge commit of `ref` into the current branch. Callers merge in a clean
   * worktree; a dirty worktree is refused with `dirty`. On conflict nothing
   * changes and the error carries `details: { paths: string[] }`.
   */
  merge(dir: string, ref: string, opts: { readonly message: string }): G<MergeOutcome>;
  /**
   * Fast-forward the current branch to `ref`; returns the new head. Callers
   * fast-forward in a clean worktree; a dirty worktree is refused with `dirty`.
   */
  fastForward(dir: string, ref: string): G<string>;
  push(
    dir: string,
    opts: { readonly url: string; readonly branch: string; readonly auth?: GitAuth },
  ): G<void>;
  /**
   * Files and symlinks under `prefix` (must end with `/`) in the working tree,
   * tracked or untracked but not excluded, sorted by code point. A prefix or
   * path that is not a working path is refused with `failed`.
   */
  listFiles(dir: string, prefix: string): G<readonly string[]>;
  /**
   * Create parents and replace content. Refuses with `failed`, before writing
   * anything, an invalid path or one below a symlinked directory.
   */
  writeFiles(dir: string, files: readonly WorkingFile[]): G<void>;
  /** Remove paths; missing ones succeed. A symlink is removed, never its target. */
  removeFiles(dir: string, paths: readonly string[]): G<void>;
}
