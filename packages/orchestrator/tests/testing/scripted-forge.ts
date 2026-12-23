import {
  domainError,
  err,
  ok,
  type Clock,
  type ForgeErrorCode,
  type RepoRef,
} from "@livespec/contracts";
import { InMemoryForge } from "@livespec/contracts/fakes";
import type { ProjectForge } from "@livespec/mcp";

/** What a scripted read answers: the item, a forge error, or nothing at all. */
export type ScriptedItem =
  | Readonly<{ title: string; body: string }>
  | Readonly<{ error: ForgeErrorCode }>
  | "never";

const REPO: RepoRef = { host: "github.com", owner: "acme", name: "shop" };
const failed = (code: ForgeErrorCode) => err(domainError(code, "scripted forge failure"));
const hang = () => Promise.withResolvers<never>().promise;

/** `InMemoryForge` with repository `acme/shop` whose issue and PR reads can be set by number. */
export class ScriptedForge extends InMemoryForge {
  readonly #issues = new Map<number, ScriptedItem>();
  readonly #pulls = new Map<number, ScriptedItem>();
  readonly #hung = Promise.withResolvers<void>();
  #refusal: string | undefined;
  /** Reads made, as `issue/<n>` and `pull-request/<n>`. */
  readonly reads: string[] = [];
  /** How often the project's forge was resolved. */
  resolutions = 0;

  constructor(clock: Clock) {
    super({ marker: "<!-- livespec -->", clock });
    this.addRepository({ repo: REPO, defaultBranch: "main", private: false });
  }

  /** Resolves once a read that never answers has started. */
  get hung(): Promise<void> {
    return this.#hung.promise;
  }

  readonly project: ProjectForge = {
    forProject: async () => {
      this.resolutions += 1;
      return this.#refusal === undefined
        ? ok({ forge: this, repo: REPO })
        : err(domainError(this.#refusal, "scripted forge refusal"));
    },
  };

  /** Makes the project's forge fail with `code`; `undefined` restores it. */
  refuse(code: string | undefined): void {
    this.#refusal = code;
  }

  setIssue(n: number, item: ScriptedItem): void {
    this.#issues.set(n, item);
  }

  setPullRequest(n: number, item: ScriptedItem): void {
    this.#pulls.set(n, item);
  }

  override async getIssue(repo: RepoRef, n: number): ReturnType<InMemoryForge["getIssue"]> {
    this.reads.push(`issue/${n}`);
    const item = this.#issues.get(n);
    if (item === undefined) return super.getIssue(repo, n);
    if (item === "never") return this.#never();
    if ("error" in item) return failed(item.error);
    return ok({ ...item, number: n, state: "open", labels: [], comments: [], url: `issue/${n}` });
  }

  override async getPullRequest(
    repo: RepoRef,
    n: number,
  ): ReturnType<InMemoryForge["getPullRequest"]> {
    this.reads.push(`pull-request/${n}`);
    const item = this.#pulls.get(n);
    if (item === undefined) return super.getPullRequest(repo, n);
    if (item === "never") return this.#never();
    if ("error" in item) return failed(item.error);
    return ok({
      ...item,
      number: n,
      head: "feature",
      base: "main",
      headSha: "sha",
      state: "open",
      comments: [],
      url: `pull/${n}`,
    });
  }

  #never(): Promise<never> {
    this.#hung.resolve();
    return hang();
  }
}
