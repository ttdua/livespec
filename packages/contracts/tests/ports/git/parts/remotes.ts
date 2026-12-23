import { domainError, type DomainError } from "../../../../src/kernel/errors.ts";
import { err, ok, type Result } from "../../../../src/kernel/result.ts";
import type { GitAuth } from "../../../../src/ports/git/port.ts";

type CheckCode = "not-found" | "unauthorized";

type Entry<R> = { readonly repo: R; readonly auth?: GitAuth };

/** Bare repositories addressed by URL, each with optional required credentials. */
export class RemoteRegistry<R> {
  readonly #entries = new Map<string, Entry<R>>();

  add(url: string, repo: R, auth?: GitAuth): void {
    this.#entries.set(url, auth === undefined ? { repo } : { repo, auth: { ...auth } });
  }

  /** The repository at `url` when `auth` matches its credentials (or it has none). */
  check(url: string, auth?: GitAuth): Result<R, DomainError<CheckCode>> {
    const entry = this.#entries.get(url);
    if (entry === undefined) return err(domainError("not-found", `no remote at ${url}`));
    const required = entry.auth;
    if (
      required !== undefined &&
      (auth?.username !== required.username || auth.token !== required.token)
    ) {
      return err(domainError("unauthorized", `credentials rejected by ${url}`));
    }
    return ok(entry.repo);
  }
}
