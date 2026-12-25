import type { Trailer } from "../../../../src/ports/git/port.ts";

export type Tree = ReadonlyMap<string, string>;

export type Commit = {
  readonly tree: Tree;
  readonly parents: readonly string[];
  readonly message: string;
  readonly trailers: readonly Trailer[];
};

/**
 * Immutable commits keyed by sha. Shas are `c<n>` from the injected counter;
 * graphs sharing one counter never collide, so commits can be copied between them.
 */
export class CommitGraph {
  readonly #commits = new Map<string, Commit>();
  readonly #next: () => number;

  constructor(next: () => number) {
    this.#next = next;
  }

  add(commit: Commit): string {
    const sha = `c${this.#next()}`;
    this.#commits.set(sha, commit);
    return sha;
  }

  get(sha: string): Commit | undefined {
    return this.#commits.get(sha);
  }

  /** A commit is its own ancestor. */
  isAncestor(ancestor: string, descendant: string): boolean {
    return this.#ancestors(descendant).includes(ancestor);
  }

  /** `a` and its ancestors without `b` and its ancestors. */
  only(a: string, b: string): string[] {
    const ofB = new Set(this.#ancestors(b));
    return this.#ancestors(a).filter((sha) => !ofB.has(sha));
  }

  /** Nearest common ancestor: one that no other common ancestor descends from. */
  mergeBase(a: string, b: string): string | undefined {
    const ofA = new Set(this.#ancestors(a));
    const common = this.#ancestors(b).filter((sha) => ofA.has(sha));
    return common.find((sha) => !common.some((o) => o !== sha && this.isAncestor(sha, o)));
  }

  /** Copy `head` and every ancestor of it this graph lacks. */
  copyMissing(from: CommitGraph, head: string): void {
    for (const sha of from.#ancestors(head)) {
      const commit = from.#commits.get(sha);
      if (commit !== undefined && !this.#commits.has(sha)) this.#commits.set(sha, commit);
    }
  }

  /** `sha` and its ancestors in breadth-first order. */
  #ancestors(sha: string): string[] {
    const seen: string[] = [];
    const queue = [sha];
    for (let current = queue.shift(); current !== undefined; current = queue.shift()) {
      if (seen.includes(current)) continue;
      const commit = this.#commits.get(current);
      if (commit === undefined) continue;
      seen.push(current);
      queue.push(...commit.parents);
    }
    return seen;
  }
}
