import {
  domainError,
  err,
  isWorkingPath,
  ok,
  type Async,
  type DomainError,
  type GitPort,
  type Result,
  type WorkingFile,
} from "@livespec/contracts";
import { invalidName, type RepoWorkspaceErrorCode } from "./errors.ts";
import { findWorktree } from "./find-worktree.ts";
import { changeBranch, changePath, clonePath, isName } from "./names.ts";
import type { Operation } from "./operation.ts";
import type { ChangeRef } from "./refs.ts";

type Out<T> = Async<T, RepoWorkspaceErrorCode>;
type Opts = {
  readonly dir: string;
  readonly files: readonly WorkingFile[];
  readonly message: string;
};

/** Make one directory of a change worktree hold exactly the given files, then commit. */
export class DirectoryCommit {
  readonly #git: GitPort;
  readonly #op: Operation;

  constructor(git: GitPort, op: Operation) {
    this.#git = git;
    this.#op = op;
  }

  async run(ref: ChangeRef, opts: Opts): Out<string | null> {
    const invalid = validate(ref, opts);
    if (invalid !== null) return invalid;
    const attrs = { owner: ref.owner, repo: ref.repo, change: ref.change, dir: opts.dir };
    return this.#op.run("commitDirectory", clonePath(ref), attrs, async () => {
      const found = await findWorktree(this.#git, clonePath(ref), {
        path: changePath(ref),
        branch: changeBranch(ref.change),
      });
      if (!found.ok) return found;
      if (found.value === null) return err(domainError("not-found", "change worktree is not open"));
      const path = found.value.path;
      const dirty = await this.#checkClean(path, opts.dir);
      if (!dirty.ok) return dirty;
      const synced = await this.#sync(path, opts);
      if (!synced.ok) return synced;
      return this.#commit(path, opts.message);
    });
  }

  async #checkClean(path: string, dir: string): Out<void> {
    const status = await this.#git.status(path);
    if (!status.ok) return status;
    if (status.value.changed.some((p) => !p.startsWith(`${dir}/`)))
      return err(domainError("dirty", "worktree has uncommitted changes outside the directory"));
    return ok(undefined);
  }

  /**
   * Not atomic: a failure after `removeFiles` leaves `dir` half-synced and uncommitted;
   * the next call replaces it again.
   */
  async #sync(path: string, opts: Opts): Out<void> {
    const listed = await this.#git.listFiles(path, `${opts.dir}/`);
    if (!listed.ok) return listed;
    const keep = new Set(opts.files.map((f) => f.path));
    const removed = await this.#git.removeFiles(
      path,
      listed.value.filter((p) => !keep.has(p)),
    );
    if (!removed.ok) return removed;
    return this.#git.writeFiles(path, opts.files);
  }

  async #commit(path: string, message: string): Out<string | null> {
    const status = await this.#git.status(path);
    if (!status.ok) return status;
    if (status.value.changed.length === 0) return ok(null);
    const commit = await this.#git.commitAll(path, { message });
    return commit.ok ? ok(commit.value.sha) : commit;
  }
}

function validate(ref: ChangeRef, opts: Opts): Result<never, DomainError<"invalid-name">> | null {
  if (!isName(ref.change)) return err(invalidName("invalid change name"));
  if (!isWorkingPath(opts.dir)) return err(invalidName("invalid directory"));
  const seen = new Set<string>();
  for (const file of opts.files) {
    if (!file.path.startsWith(`${opts.dir}/`) || !isWorkingPath(file.path))
      return err(invalidName("file lies outside the directory"));
    if (seen.has(file.path)) return err(invalidName("duplicate file path"));
    seen.add(file.path);
  }
  return null;
}
