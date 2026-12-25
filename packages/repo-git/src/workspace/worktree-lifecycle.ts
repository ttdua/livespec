import {
  domainError,
  err,
  ok,
  type Async,
  type DomainError,
  type GitErrorCode,
  type GitPort,
  type Logger,
  type MergeOutcome,
  type SpanAttributes,
  type WorktreeInfo,
} from "@livespec/contracts";
import { invalidName, type RepoWorkspaceErrorCode } from "./errors.ts";
import {
  changeBranch,
  changePath,
  clonePath,
  isName,
  isVerifyId,
  unitBranch,
  unitPath,
  verifyBaseBranch,
  verifyBasePath,
} from "./names.ts";
import { findWorktree } from "./find-worktree.ts";
import type { Operation } from "./operation.ts";
import type { ChangeRef, RepoRef, UnitRef } from "./refs.ts";

type Out<T> = Async<T, RepoWorkspaceErrorCode>;
type Target = { readonly path: string; readonly branch: string };

const WORKTREES = "/.worktrees/";

/** Open, merge and remove change and unit worktrees. */
export class WorktreeLifecycle {
  readonly #git: GitPort;
  readonly #op: Operation;
  readonly #logger: Logger;

  constructor(git: GitPort, op: Operation, logger: Logger) {
    this.#git = git;
    this.#op = op;
    this.#logger = logger;
  }

  async openChange(ref: ChangeRef, opts: { readonly from: string }): Out<WorktreeInfo> {
    if (!isName(ref.change)) return err(invalidName("invalid change name"));
    const target = { path: changePath(ref), branch: changeBranch(ref.change) };
    return this.#op.run("openChange", clonePath(ref), attrs(ref), () =>
      this.#open(clonePath(ref), target, opts.from),
    );
  }

  async openUnit(ref: UnitRef): Out<WorktreeInfo> {
    const invalid = checkUnit(ref);
    if (invalid !== null) return invalid;
    const target = { path: unitPath(ref), branch: unitBranch(ref.change, ref.unit) };
    return this.#op.run("openUnit", clonePath(ref), attrs(ref), async () => {
      const parent = await findWorktree(this.#git, clonePath(ref), {
        path: changePath(ref),
        branch: changeBranch(ref.change),
      });
      if (!parent.ok) return parent;
      if (parent.value === null)
        return err(domainError("not-found", "change worktree is not open"));
      return this.#open(clonePath(ref), target, changeBranch(ref.change));
    });
  }

  async mergeUnit(ref: UnitRef): Out<MergeOutcome> {
    const invalid = checkUnit(ref);
    if (invalid !== null) return invalid;
    return this.#op.run("mergeUnit", clonePath(ref), attrs(ref), async () => {
      for (const dir of [unitPath(ref), changePath(ref)]) {
        const status = await this.#git.status(dir);
        if (!status.ok) return status;
        if (!status.value.clean)
          return err(domainError("dirty", "worktree has uncommitted changes"));
      }
      const merged = await this.#git.merge(changePath(ref), unitBranch(ref.change, ref.unit), {
        message: `Merge unit ${ref.change}--${ref.unit}`,
      });
      if (!merged.ok && merged.error.code === "conflict") {
        this.#logger.warn("repo.mergeUnit conflict", {
          ...attrs(ref),
          paths: merged.error.details?.["paths"] ?? [],
        });
      }
      return merged;
    });
  }

  async removeUnit(ref: UnitRef, opts?: { readonly force?: boolean }): Out<void> {
    const invalid = checkUnit(ref);
    if (invalid !== null) return invalid;
    const target = { path: unitPath(ref), branch: unitBranch(ref.change, ref.unit) };
    return this.#op.run("removeUnit", clonePath(ref), attrs(ref), async () => {
      const found = await findWorktree(this.#git, clonePath(ref), target);
      if (!found.ok) return found;
      return this.#remove(
        clonePath(ref),
        found.value === null ? [] : [found.value],
        [target.branch],
        opts,
      );
    });
  }

  async removeChange(ref: ChangeRef, opts?: { readonly force?: boolean }): Out<void> {
    if (!isName(ref.change)) return err(invalidName("invalid change name"));
    return this.#op.run("removeChange", clonePath(ref), attrs(ref), async () => {
      const clone = clonePath(ref);
      const listed = await this.#git.listWorktrees(clone);
      if (!listed.ok) return listed;
      const own = changeBranch(ref.change);
      const inFolder = listed.value.filter(
        (w): w is WorktreeInfo & { branch: string } =>
          w.branch !== null && w.path.includes(WORKTREES),
      );
      const units = inFolder.filter((w) => w.branch.startsWith(`${own}--`));
      const change = inFolder.filter(
        (w) => w.branch === own && w.path.endsWith(`${WORKTREES}${ref.change}`),
      );
      return this.#remove(clone, [...units, ...change], [own], opts);
    });
  }

  async resolveCommit(ref: RepoRef, rev: string): Out<string> {
    return this.#op.run("resolve-commit", clonePath(ref), repoAttrs(ref), () =>
      this.#git.resolveRef(clonePath(ref), rev),
    );
  }

  async openVerifyBase(
    ref: RepoRef,
    opts: { readonly id: string; readonly sha: string },
  ): Out<WorktreeInfo> {
    if (!isVerifyId(opts.id)) return err(invalidName("invalid verify id"));
    return this.#op.run("open-verify-base", clonePath(ref), repoAttrs(ref), () =>
      this.#git.addWorktree(clonePath(ref), {
        path: verifyBasePath(ref, opts.id),
        branch: verifyBaseBranch(opts.id),
        from: opts.sha,
      }),
    );
  }

  /** Forced and repeatable: a missing worktree or branch is fine. */
  async removeVerifyBase(ref: RepoRef, opts: { readonly id: string }): Out<void> {
    if (!isVerifyId(opts.id)) return err(invalidName("invalid verify id"));
    return this.#op.run("remove-verify-base", clonePath(ref), repoAttrs(ref), async () => {
      const clone = clonePath(ref);
      const removed = await this.#git.removeWorktree(clone, verifyBasePath(ref, opts.id), {
        force: true,
      });
      if (!removed.ok && removed.error.code !== "not-found") return removed;
      const deleted = await this.#git.deleteBranch(clone, verifyBaseBranch(opts.id));
      if (!deleted.ok && deleted.error.code !== "not-found") return deleted;
      return ok(undefined);
    });
  }

  async #open(clone: string, target: Target, from: string): Out<WorktreeInfo> {
    const existing = await findWorktree(this.#git, clone, target);
    if (!existing.ok) return existing;
    if (existing.value !== null) return ok(existing.value);
    return this.#git.addWorktree(clone, { ...target, from });
  }

  /**
   * Removes the worktrees without force, unless one has uncommitted changes, an initialised
   * submodule or a status that cannot be read. One that is not found comes first, because git refuses
   * it with `dirty` while its folder exists.
   */
  async #removeClean(clone: string, targets: readonly WorktreeInfo[]): Out<void> {
    const notFound: WorktreeInfo[] = [];
    const clean: WorktreeInfo[] = [];
    for (const target of targets) {
      const status = await this.#git.status(target.path);
      if (!status.ok && status.error.code !== "not-found") return err(unreadable(status.error));
      if (status.ok && !status.value.clean)
        return err(domainError("dirty", "worktree has uncommitted changes"));
      if (status.ok && status.value.hasSubmodules === true)
        return err(domainError("dirty", "worktree has an initialised submodule"));
      (status.ok ? clean : notFound).push(target);
    }
    return this.#removeWorktrees(clone, [...notFound, ...clean], false);
  }

  async #removeWorktrees(
    clone: string,
    targets: readonly WorktreeInfo[],
    force: boolean,
  ): Out<void> {
    for (const { path } of targets) {
      const removed = await this.#git.removeWorktree(clone, path, { force });
      if (!removed.ok && removed.error.code !== "not-found") return removed;
    }
    return ok(undefined);
  }

  /**
   * All-or-nothing dirty check, then remove each worktree and delete its branch and
   * every branch in `extraBranches` (leftovers of a partial cleanup); a missing branch is fine.
   */
  async #remove(
    clone: string,
    targets: readonly WorktreeInfo[],
    extraBranches: readonly string[],
    opts?: { readonly force?: boolean },
  ): Out<void> {
    const removed =
      opts?.force === true
        ? await this.#removeWorktrees(clone, targets, true)
        : await this.#removeClean(clone, targets);
    if (!removed.ok) return removed;
    const branches = new Set([
      ...targets.flatMap((t) => (t.branch === null ? [] : [t.branch])),
      ...extraBranches,
    ]);
    for (const branch of branches) {
      const deleted = await this.#git.deleteBranch(clone, branch);
      if (!deleted.ok && deleted.error.code !== "not-found") return deleted;
    }
    return ok(undefined);
  }
}

/** The refusal to remove a worktree whose status failed with `error`. */
function unreadable(error: DomainError<GitErrorCode>): DomainError<"dirty"> {
  const { code, message, details } = error;
  const reason = `worktree status cannot be read: ${message}`;
  return domainError("dirty", reason, { ...details, statusCode: code });
}

function checkUnit(ref: UnitRef) {
  if (!isName(ref.change)) return err(invalidName("invalid change name"));
  if (!isName(ref.unit)) return err(invalidName("invalid unit name"));
  return null;
}

function attrs(ref: ChangeRef | UnitRef): SpanAttributes {
  const base = { owner: ref.owner, repo: ref.repo, change: ref.change };
  return "unit" in ref ? { ...base, unit: ref.unit } : base;
}

function repoAttrs(ref: RepoRef): SpanAttributes {
  return { owner: ref.owner, repo: ref.repo };
}
