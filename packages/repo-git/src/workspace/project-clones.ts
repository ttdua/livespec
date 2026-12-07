import { err, ok, domainError, type GitAuth, type GitPort } from "@livespec/contracts";
import type { RepoWorkspaceErrorCode } from "./errors.ts";
import type { Async } from "@livespec/contracts";
import { checkUrl, clonePath, isOwnerOrRepo, sameRepository } from "./names.ts";
import type { Operation } from "./operation.ts";
import type { ProjectClone, RepoRef } from "./refs.ts";
import { invalidName } from "./errors.ts";

const PUSH_GUARD = "disabled://agents-cannot-push";

/** Clone, reuse, push guard and excludes of a main clone. */
export class ProjectClones {
  readonly #git: GitPort;
  readonly #op: Operation;
  readonly #schemes: readonly string[];

  constructor(git: GitPort, op: Operation, schemes: readonly string[]) {
    this.#git = git;
    this.#op = op;
    this.#schemes = schemes;
  }

  async open(
    ref: RepoRef,
    opts: { readonly url: string; readonly auth?: GitAuth },
  ): Async<ProjectClone, RepoWorkspaceErrorCode> {
    if (!isOwnerOrRepo(ref.owner) || !isOwnerOrRepo(ref.repo)) {
      return err(invalidName("owner and repository must be plain names"));
    }
    const url = checkUrl(opts.url, this.#schemes);
    if (!url.ok) return url;
    const path = clonePath(ref);
    return this.#op.run("openProject", path, { owner: ref.owner, repo: ref.repo }, () =>
      this.#prepare(path, opts),
    );
  }

  async #prepare(
    path: string,
    opts: { readonly url: string; readonly auth?: GitAuth },
  ): Async<ProjectClone, RepoWorkspaceErrorCode> {
    const existing = await this.#git.status(path);
    let reused = false;
    if (existing.ok) {
      const origin = await this.#git.getConfig(path, "remote.origin.url");
      if (!origin.ok) return origin;
      if (origin.value === null || !sameRepository(origin.value, opts.url)) {
        return err(domainError("origin-mismatch", "clone path holds another repository"));
      }
      reused = true;
    } else if (existing.error.code === "not-found") {
      const cloned = await this.#git.clone(opts.url, path, opts.auth);
      if (!cloned.ok) return cloned;
    } else {
      return existing;
    }
    const guard = await this.#git.setConfig(path, "remote.origin.pushurl", PUSH_GUARD);
    if (!guard.ok) return guard;
    const exclude = await this.#git.addExcludes(path, [".worktrees/"]);
    if (!exclude.ok) return exclude;
    const status = await this.#git.status(path);
    if (!status.ok) return status;
    return ok({ path, head: status.value.head, reused });
  }
}
