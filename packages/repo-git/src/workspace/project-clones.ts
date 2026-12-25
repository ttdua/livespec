import {
  domainError,
  err,
  ok,
  type Async,
  type GitAuth,
  type GitPort,
  type ProjectId,
} from "@livespec/contracts";
import { createCloneEmitter, type CloneEmitter, type CloneEventsDeps } from "./clone-events.ts";
import { invalidName, type RepoWorkspaceErrorCode } from "./errors.ts";
import { checkUrl, clonePath, isOwnerOrRepo, sameRepository } from "./names.ts";
import type { Operation } from "./operation.ts";
import type { ProjectClone, RepoRef } from "./refs.ts";

const PUSH_GUARD = "disabled://agents-cannot-push";

export type OpenProjectOptions = {
  readonly url: string;
  readonly auth?: GitAuth;
  readonly signal?: AbortSignal;
  readonly events?: { readonly projectId: ProjectId; readonly host: string };
};

/** Clone, reuse, push guard and excludes of a main clone. */
export class ProjectClones {
  readonly #git: GitPort;
  readonly #op: Operation;
  readonly #schemes: readonly string[];
  readonly #events: CloneEventsDeps | undefined;

  constructor(git: GitPort, op: Operation, schemes: readonly string[], events?: CloneEventsDeps) {
    this.#git = git;
    this.#op = op;
    this.#schemes = schemes;
    this.#events = events;
  }

  async open(ref: RepoRef, opts: OpenProjectOptions): Async<ProjectClone, RepoWorkspaceErrorCode> {
    if (!isOwnerOrRepo(ref.owner) || !isOwnerOrRepo(ref.repo)) {
      return err(invalidName("owner and repository must be plain names"));
    }
    const url = checkUrl(opts.url, this.#schemes);
    if (!url.ok) return url;
    const path = clonePath(ref);
    return this.#op.run("openProject", path, { owner: ref.owner, repo: ref.repo }, () =>
      this.#prepare(ref, path, opts),
    );
  }

  async #prepare(
    ref: RepoRef,
    path: string,
    opts: OpenProjectOptions,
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
      const cloned = await this.#clone(ref, path, opts);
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

  /** Clones unless the signal is already aborted; reports events when the caller asked for them. */
  async #clone(
    ref: RepoRef,
    path: string,
    opts: OpenProjectOptions,
  ): Async<void, RepoWorkspaceErrorCode> {
    const emitter = this.#emitter(ref, opts);
    if (opts.signal?.aborted === true) {
      await emitter?.finish("cancelled");
      return err(cancelled());
    }
    try {
      const result = await this.#git.clone(opts.url, path, opts.auth, {
        ...(opts.signal === undefined ? {} : { signal: opts.signal }),
        ...(emitter === undefined ? {} : { onProgress: (p) => emitter.onProgress(p) }),
      });
      if (emitter !== undefined) {
        const outcome = result.ok
          ? "succeeded"
          : result.error.details?.cancelled === true
            ? "cancelled"
            : "failed";
        await emitter.finish(outcome);
      }
      return result;
    } finally {
      emitter?.close();
    }
  }

  #emitter(ref: RepoRef, opts: OpenProjectOptions): CloneEmitter | undefined {
    if (!this.#events || !opts.events) return undefined;
    const { projectId, host } = opts.events;
    return createCloneEmitter(this.#events, projectId, { host, owner: ref.owner, name: ref.repo });
  }
}

const cancelled = () => domainError("failed", "clone cancelled", { cancelled: true });
