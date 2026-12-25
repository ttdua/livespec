import type { Async } from "../../kernel/result.ts";
import type { RepoRef } from "../../kernel/records.ts";

export type ForgeErrorCode =
  "not-found" | "unauthorized" | "conflict" | "invalid" | "rate-limited" | "unavailable";

export type ForgeRepository = {
  readonly repo: RepoRef;
  readonly defaultBranch: string;
  readonly private: boolean;
  readonly permissions: { readonly push: boolean; readonly issues: boolean };
};

export type ForgeComment = {
  readonly id: string;
  readonly author: string;
  readonly body: string;
  readonly createdAt: Date;
};

export type ForgeIssue = {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly state: "open" | "closed";
  readonly labels: readonly string[];
  readonly comments: readonly ForgeComment[];
  readonly url: string;
};

export type ForgeIssueSummary = Omit<ForgeIssue, "comments" | "body">;

/** An issue or pull request in a combined list or search. */
export type ForgeItemSummary = {
  readonly number: number;
  readonly kind: "issue" | "pull-request";
  readonly title: string;
  readonly state: "open" | "closed" | "merged";
  readonly url: string;
};

/** One issue or pull request read by number, with its body and without its comments. */
export type ForgeItem = ForgeItemSummary & { readonly body: string };

export type NewIssue = {
  readonly title: string;
  readonly body: string;
  readonly labels?: readonly string[];
};

export type ForgeLabel = {
  readonly name: string;
  readonly color: string;
  readonly description?: string;
};

export type PullRequest = {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  /** The head branch. A merged pull request keeps its name, also after the branch was deleted. */
  readonly head: string;
  readonly base: string;
  /**
   * The head commit. That of a merged pull request is the one it was merged with, also after the
   * branch moved or was deleted.
   */
  readonly headSha: string;
  readonly state: "open" | "closed" | "merged";
  readonly comments: readonly ForgeComment[];
  readonly url: string;
  /** The merge commit. Present only when `state` is `merged`. */
  readonly mergeSha?: string;
  /** Set when the head branch is not in the repository itself, a deleted fork included. */
  readonly fromFork?: true;
};

export type NewPullRequest = {
  readonly title: string;
  readonly body: string;
  readonly head: string;
  readonly base: string;
};

export type PullRequestPatch = {
  readonly title?: string;
  readonly body?: string;
};

export type CheckRun = {
  readonly name: string;
  readonly state: "pending" | "success" | "failure";
  readonly url?: string;
  /** Set when the forge requires this check to merge into the pull request's base branch. */
  readonly required?: true;
};

/**
 * The checks of a pull request's head. A required check that has not reported is listed as
 * `pending` and counts in `state`. No check is marked when the forge does not show which checks
 * are required.
 */
export type CheckSummary = {
  readonly state: "none" | "pending" | "success" | "failure";
  readonly checks: readonly CheckRun[];
};

export type MergeResult = { readonly sha: string };

type F<T> = Async<T, ForgeErrorCode>;

/**
 * One forge account. Issues and pull requests share one number space per
 * repository; issue lists and searches never return pull requests.
 * Adapters: GitHub, Gitea; fake: `InMemoryForge`.
 */
export interface ForgePort {
  listRepositories(): F<readonly ForgeRepository[]>;
  listOpenIssues(repo: RepoRef): F<readonly ForgeIssueSummary[]>;
  searchIssues(repo: RepoRef, text: string): F<readonly ForgeIssueSummary[]>;
  /** Open issues and pull requests together. */
  listOpenItems(repo: RepoRef): F<readonly ForgeItemSummary[]>;
  /** Open and closed issues and pull requests together, at most 50 hits. */
  searchItems(repo: RepoRef, text: string): F<readonly ForgeItemSummary[]>;
  /**
   * Reads issues and pull requests by number. Each found item is returned once, in no
   * guaranteed order; numbers the repository does not have are left out. A repository that is
   * not found fails with `not-found`. No numbers give an empty answer without a look at the
   * repository.
   */
  getItems(repo: RepoRef, numbers: readonly number[]): F<readonly ForgeItem[]>;
  getIssue(repo: RepoRef, n: number): F<ForgeIssue>;
  createIssue(repo: RepoRef, issue: NewIssue): F<ForgeIssue>;
  ensureLabel(repo: RepoRef, label: ForgeLabel): F<void>;
  addLabels(repo: RepoRef, n: number, labels: readonly string[]): F<void>;
  removeLabel(repo: RepoRef, n: number, label: string): F<void>;
  /** Comment on an issue or a pull request. */
  comment(repo: RepoRef, n: number, body: string): F<ForgeComment>;
  closeIssue(repo: RepoRef, n: number): F<void>;
  createPullRequest(repo: RepoRef, pr: NewPullRequest): F<PullRequest>;
  /** Answers and fails as `getPullRequest` does. */
  updatePullRequest(repo: RepoRef, n: number, patch: PullRequestPatch): F<PullRequest>;
  /**
   * A merged pull request whose merged head the forge does not show is `unavailable` with
   * `details: { head: string; fromFork?: true }`, as `PullRequest` has them. No other failure
   * carries these details.
   */
  getPullRequest(repo: RepoRef, n: number): F<PullRequest>;
  closePullRequest(repo: RepoRef, n: number): F<void>;
  getChecks(repo: RepoRef, n: number): F<CheckSummary>;
  squashMerge(
    repo: RepoRef,
    n: number,
    opts: { readonly expectedHeadSha: string; readonly title: string; readonly message: string },
  ): F<MergeResult>;
  /** Deletes a branch of the repository. A branch that does not exist succeeds. */
  deleteBranch(repo: RepoRef, branch: string): F<void>;
}

/** Cap on combined item searches. */
export const ITEM_SEARCH_LIMIT = 50;

/**
 * Merges the issue hits and the pull-request hits of one search: de-duplicated by number
 * (first kind wins), then interleaved so that a full list of one kind cannot push the
 * other out, capped at `ITEM_SEARCH_LIMIT`.
 */
export function mergeItemHits(
  issues: readonly ForgeItemSummary[],
  pulls: readonly ForgeItemSummary[],
): ForgeItemSummary[] {
  const seen = new Set<number>();
  const out: ForgeItemSummary[] = [];
  const longest = Math.max(issues.length, pulls.length);
  for (let i = 0; i < longest && out.length < ITEM_SEARCH_LIMIT; i++) {
    for (const item of [issues[i], pulls[i]]) {
      if (item === undefined || seen.has(item.number)) continue;
      seen.add(item.number);
      out.push(item);
      if (out.length === ITEM_SEARCH_LIMIT) break;
    }
  }
  return out;
}

/** Body as stored on the forge: marker line, blank line, then the body. */
export function withMarker(marker: string, body: string): string {
  return `${marker}\n\n${body}`;
}
