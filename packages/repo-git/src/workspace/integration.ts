import {
  domainError,
  err,
  ok,
  type Async,
  type GitAuth,
  type GitPort,
  type Logger,
} from "@livespec/contracts";
import { invalidName, type RepoWorkspaceErrorCode } from "./errors.ts";
import { checkUrl, clonePath, isOwnerOrRepo, isPushBranch } from "./names.ts";
import type { Operation } from "./operation.ts";
import type { RepoRef } from "./refs.ts";

type Out<T> = Async<T, RepoWorkspaceErrorCode>;

/** Main clone fetch and fast-forward, guarded push and skill link excludes. */
export class Integration {
  readonly #git: GitPort;
  readonly #op: Operation;
  readonly #logger: Logger;
  readonly #schemes: readonly string[];

  constructor(git: GitPort, op: Operation, logger: Logger, schemes: readonly string[]) {
    this.#schemes = schemes;
    this.#git = git;
    this.#op = op;
    this.#logger = logger;
  }

  async fastForwardMain(
    ref: RepoRef,
    opts: { readonly branch: string; readonly auth?: GitAuth },
  ): Out<string> {
    const invalid = checkRepo(ref);
    if (invalid !== null) return invalid;
    const clone = clonePath(ref);
    const attrs = { owner: ref.owner, repo: ref.repo };
    return this.#op.run("fastForwardMain", clone, attrs, async () => {
      const result = await this.#fastForward(clone, opts);
      if (!result.ok) {
        this.#logger.error("repo.fastForwardMain failed", { ...attrs, code: result.error.code });
      }
      return result;
    });
  }

  async fetchMain(ref: RepoRef, opts: { readonly auth?: GitAuth }): Out<void> {
    const invalid = checkRepo(ref);
    if (invalid !== null) return invalid;
    const clone = clonePath(ref);
    return this.#op.run("fetchMain", clone, { owner: ref.owner, repo: ref.repo }, () =>
      this.#fetch(clone, opts.auth),
    );
  }

  async push(ref: RepoRef, opts: { readonly branch: string; readonly auth?: GitAuth }): Out<void> {
    const invalid = checkRepo(ref);
    if (invalid !== null) return invalid;
    if (!isPushBranch(opts.branch)) {
      return err(
        domainError("push-refused", "only livespec change or unit branches can be pushed"),
      );
    }
    const clone = clonePath(ref);
    return this.#op.run("push", clone, { owner: ref.owner, repo: ref.repo }, async () => {
      const url = await this.#originUrl(clone);
      if (!url.ok) return url;
      return this.#git.push(clone, {
        url: url.value,
        branch: opts.branch,
        ...(opts.auth === undefined ? {} : { auth: opts.auth }),
      });
    });
  }

  async excludeSkillLinks(ref: RepoRef, patterns: readonly string[]): Out<void> {
    const invalid = checkRepo(ref);
    if (invalid !== null) return invalid;
    const clone = clonePath(ref);
    return this.#op.run("excludeSkillLinks", clone, { owner: ref.owner, repo: ref.repo }, () =>
      this.#git.addExcludes(clone, patterns),
    );
  }

  /** The stored origin, re-validated before any credentialed call. */
  async #originUrl(clone: string): Out<string> {
    const url = await this.#git.getConfig(clone, "remote.origin.url");
    if (!url.ok) return url;
    if (url.value === null) return err(domainError("not-found", "clone has no origin url"));
    const checked = checkUrl(url.value, this.#schemes);
    return checked.ok ? ok(url.value) : checked;
  }

  async #fetch(clone: string, auth: GitAuth | undefined): Out<void> {
    const origin = await this.#originUrl(clone);
    return origin.ok ? this.#git.fetch(clone, auth) : origin;
  }

  async #fastForward(
    clone: string,
    opts: { readonly branch: string; readonly auth?: GitAuth },
  ): Out<string> {
    const fetched = await this.#fetch(clone, opts.auth);
    if (!fetched.ok) return fetched;
    const status = await this.#git.status(clone);
    if (!status.ok) return status;
    if (status.value.branch !== opts.branch) {
      return err(domainError("failed", `main clone is not on ${opts.branch}`));
    }
    return this.#git.fastForward(clone, `origin/${opts.branch}`);
  }
}

function checkRepo(ref: RepoRef) {
  return isOwnerOrRepo(ref.owner) && isOwnerOrRepo(ref.repo)
    ? null
    : err(invalidName("owner and repository must be plain names"));
}
