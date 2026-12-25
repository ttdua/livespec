import { domainError, type DomainError } from "../../../src/kernel/errors.ts";
import type { RepoRef } from "../../../src/kernel/records.ts";
import { err, ok, type Result } from "../../../src/kernel/result.ts";
import type { Clock } from "../../../src/ports/clock/port.ts";
import {
  withMarker,
  type CheckRun,
  type CheckSummary,
  type ForgeComment,
  type ForgeErrorCode,
  type ForgeIssue,
  type ForgeIssueSummary,
  type ForgeItem,
  type ForgeItemSummary,
  type ForgeLabel,
  type ForgePort,
  type ForgeRepository,
  mergeItemHits,
  type MergeResult,
  type NewIssue,
  type NewPullRequest,
  type PullRequest,
  type PullRequestPatch,
} from "../../../src/ports/forge/port.ts";
import { IssueStore } from "./parts/issue-store.ts";
import { PullStore } from "./parts/pull-store.ts";

type R<T> = Result<T, DomainError<ForgeErrorCode>>;

type RepoState = {
  readonly info: ForgeRepository;
  readonly issues: IssueStore;
  readonly pulls: PullStore;
  readonly heads: Map<string, string>;
  /** Required check names per base branch. */
  readonly required: Map<string, readonly string[]>;
  /** Raises the shared number counter past `n`. */
  readonly reserve: (n: number) => void;
};

const AUTHOR = "livespec";

const keyOf = (r: RepoRef) => `${r.host}/${r.owner}/${r.name}`;

/** Deterministic in-memory forge: ids from counters, time from the injected clock. */
export class InMemoryForge implements ForgePort {
  readonly #marker: string;
  readonly #clock: Clock;
  readonly #repos = new Map<string, RepoState>();
  readonly #failures = new Map<keyof ForgePort, ForgeErrorCode[]>();
  #commentSeq = 0;

  constructor(opts: { marker: string; clock: Clock }) {
    this.#marker = opts.marker;
    this.#clock = opts.clock;
  }

  // --- control hooks ---

  addRepository(
    r: Omit<ForgeRepository, "permissions"> & {
      permissions?: Partial<ForgeRepository["permissions"]>;
    },
  ): void {
    const key = keyOf(r.repo);
    if (this.#repos.has(key)) return;
    const heads = new Map<string, string>();
    const required = new Map<string, readonly string[]>();
    let number = 0;
    const next = () => ++number;
    const reserve = (n: number) => {
      number = Math.max(number, n);
    };
    const base = `https://${r.repo.host}/${r.repo.owner}/${r.repo.name}`;
    this.#repos.set(key, {
      info: structuredClone({
        ...r,
        permissions: { push: r.permissions?.push ?? true, issues: r.permissions?.issues ?? true },
      }),
      issues: new IssueStore(next, (n) => `${base}/issues/${n}`),
      pulls: new PullStore(
        next,
        (n) => `${base}/pull/${n}`,
        (b) => heads.get(b),
        (b) => required.get(b) ?? [],
      ),
      heads,
      required,
      reserve,
    });
  }

  /** Also moves the head of the open pull requests from `branch`. */
  setBranchHead(repo: RepoRef, branch: string, sha: string): void {
    const state = this.#must(repo);
    state.heads.set(branch, sha);
    state.pulls.moveHead(branch, sha);
  }

  /** Replaces the check names required to merge into `base`. */
  setRequiredChecks(repo: RepoRef, base: string, names: string[]): void {
    this.#must(repo).required.set(base, [...names]);
  }

  /** Merges an open pull request as someone on the forge would; returns the merge commit sha. */
  mergeOnForge(repo: RepoRef, prNumber: number): string {
    const result = this.#must(repo).pulls.merge(prNumber);
    if (!result.ok) throw new Error(result.error.message);
    return result.value.sha;
  }

  retarget(repo: RepoRef, prNumber: number, base: string): void {
    const result = this.#must(repo).pulls.retarget(prNumber, base);
    if (!result.ok) throw new Error(result.error.message);
  }

  /**
   * Opens a pull request from the branch `pr.head` of a fork; returns its number. The head needs no
   * branch in the repository, `setBranchHead` never moves it, and the body is stored as given.
   */
  openForkPull(repo: RepoRef, pr: NewPullRequest): number {
    return this.#must(repo).pulls.createFromFork(pr);
  }

  setChecks(repo: RepoRef, prNumber: number, checks: CheckRun[]): void {
    const result = this.#must(repo).pulls.setChecks(prNumber, checks);
    if (!result.ok) throw new Error(`no pull request ${prNumber}`);
  }

  /** Changes the state of an existing item; an issue cannot be merged. */
  setItemState(repo: RepoRef, number: number, state: "open" | "closed" | "merged"): void {
    const s = this.#must(repo);
    if (s.pulls.has(number)) {
      s.pulls.setState(number, state);
      return;
    }
    if (!s.issues.has(number)) throw new Error(`no item ${number}`);
    if (state === "merged") throw new Error("an issue cannot be merged");
    s.issues.setState(number, state);
  }

  failNext(op: keyof ForgePort, code: ForgeErrorCode): void {
    const queue = this.#failures.get(op) ?? [];
    queue.push(code);
    this.#failures.set(op, queue);
  }

  // --- ForgePort ---

  async listRepositories(): Promise<R<readonly ForgeRepository[]>> {
    return this.#run("listRepositories", () =>
      ok([...this.#repos.values()].map((s) => structuredClone(s.info))),
    );
  }

  async listOpenIssues(repo: RepoRef): Promise<R<readonly ForgeIssueSummary[]>> {
    return this.#in("listOpenIssues", repo, (s) => ok(s.issues.listOpen().map(summary)));
  }

  async searchIssues(repo: RepoRef, text: string): Promise<R<readonly ForgeIssueSummary[]>> {
    return this.#in("searchIssues", repo, (s) => ok(s.issues.search(text).map(summary)));
  }

  async listOpenItems(repo: RepoRef): Promise<R<readonly ForgeItemSummary[]>> {
    return this.#in("listOpenItems", repo, (s) =>
      ok([...s.issues.listOpen().map(issueItem), ...s.pulls.listOpen().map(pullItem)]),
    );
  }

  async searchItems(repo: RepoRef, text: string): Promise<R<readonly ForgeItemSummary[]>> {
    return this.#in("searchItems", repo, (s) =>
      ok(mergeItemHits(s.issues.search(text).map(issueItem), s.pulls.search(text).map(pullItem))),
    );
  }

  /** Places an item at a fixed number; the shared counter moves past it. */
  seedItem(
    repo: RepoRef,
    item: {
      number: number;
      kind: "issue" | "pull-request";
      title: string;
      state: "open" | "closed" | "merged";
    },
  ): void {
    const s = this.#must(repo);
    if (s.issues.has(item.number) || s.pulls.has(item.number)) {
      throw new Error(`number ${item.number} is already used`);
    }
    if (item.kind === "issue") {
      if (item.state === "merged") throw new Error("an issue cannot be merged");
      s.issues.seed(item.number, item.title, item.state);
    } else {
      s.pulls.seed(item.number, item.title, item.state);
    }
    s.reserve(item.number);
  }

  async getItems(repo: RepoRef, numbers: readonly number[]): Promise<R<readonly ForgeItem[]>> {
    if (numbers.length === 0) return this.#run("getItems", () => ok([]));
    return this.#in("getItems", repo, (s) =>
      ok([...new Set(numbers)].flatMap((n) => readItem(s, n))),
    );
  }

  async getIssue(repo: RepoRef, n: number): Promise<R<ForgeIssue>> {
    return this.#in("getIssue", repo, (s) => s.issues.get(n));
  }

  async createIssue(repo: RepoRef, issue: NewIssue): Promise<R<ForgeIssue>> {
    return this.#in("createIssue", repo, (s) =>
      ok(s.issues.create(issue, withMarker(this.#marker, issue.body))),
    );
  }

  async ensureLabel(repo: RepoRef, label: ForgeLabel): Promise<R<void>> {
    return this.#in("ensureLabel", repo, (s) => {
      s.issues.ensureLabel(label);
      return ok(undefined);
    });
  }

  async addLabels(repo: RepoRef, n: number, labels: readonly string[]): Promise<R<void>> {
    return this.#in("addLabels", repo, (s) => s.issues.addLabels(n, labels));
  }

  async removeLabel(repo: RepoRef, n: number, label: string): Promise<R<void>> {
    return this.#in("removeLabel", repo, (s) => s.issues.removeLabel(n, label));
  }

  async comment(repo: RepoRef, n: number, body: string): Promise<R<ForgeComment>> {
    return this.#in("comment", repo, (s) => {
      const comment: ForgeComment = {
        id: `comment-${++this.#commentSeq}`,
        author: AUTHOR,
        body: withMarker(this.#marker, body),
        createdAt: this.#clock.now(),
      };
      if (s.issues.has(n)) return s.issues.addComment(n, comment);
      return s.pulls.addComment(n, comment);
    });
  }

  async closeIssue(repo: RepoRef, n: number): Promise<R<void>> {
    return this.#in("closeIssue", repo, (s) => s.issues.close(n));
  }

  async createPullRequest(repo: RepoRef, pr: NewPullRequest): Promise<R<PullRequest>> {
    return this.#in("createPullRequest", repo, (s) =>
      s.pulls.create(pr, withMarker(this.#marker, pr.body)),
    );
  }

  async updatePullRequest(
    repo: RepoRef,
    n: number,
    patch: PullRequestPatch,
  ): Promise<R<PullRequest>> {
    return this.#in("updatePullRequest", repo, (s) =>
      s.pulls.update(
        n,
        patch,
        patch.body === undefined ? undefined : withMarker(this.#marker, patch.body),
      ),
    );
  }

  async getPullRequest(repo: RepoRef, n: number): Promise<R<PullRequest>> {
    return this.#in("getPullRequest", repo, (s) => s.pulls.get(n));
  }

  async closePullRequest(repo: RepoRef, n: number): Promise<R<void>> {
    return this.#in("closePullRequest", repo, (s) => s.pulls.close(n));
  }

  async getChecks(repo: RepoRef, n: number): Promise<R<CheckSummary>> {
    return this.#in("getChecks", repo, (s) => s.pulls.checks(n));
  }

  async squashMerge(
    repo: RepoRef,
    n: number,
    opts: { readonly expectedHeadSha: string; readonly title: string; readonly message: string },
  ): Promise<R<MergeResult>> {
    return this.#in("squashMerge", repo, (s) => s.pulls.squashMerge(n, opts.expectedHeadSha));
  }

  async deleteBranch(repo: RepoRef, branch: string): Promise<R<void>> {
    return this.#in("deleteBranch", repo, (s) => {
      s.heads.delete(branch);
      return ok(undefined);
    });
  }

  // --- internals ---

  #must(repo: RepoRef): RepoState {
    const state = this.#repos.get(keyOf(repo));
    if (state === undefined) throw new Error(`repository ${keyOf(repo)} was not added`);
    return state;
  }

  #run<T>(op: keyof ForgePort, body: () => R<T>): R<T> {
    const code = this.#failures.get(op)?.shift();
    if (code !== undefined) return err(domainError(code, `${op} failed (arranged)`));
    return body();
  }

  #in<T>(op: keyof ForgePort, repo: RepoRef, body: (s: RepoState) => R<T>): R<T> {
    return this.#run(op, () => {
      const state = this.#repos.get(keyOf(repo));
      if (state === undefined) return err(domainError("not-found", `repository ${keyOf(repo)}`));
      return body(state);
    });
  }
}

/** The item with this number, or nothing. */
function readItem(s: RepoState, n: number): ForgeItem[] {
  const issue = s.issues.get(n);
  if (issue.ok) return [{ ...issueItem(issue.value), body: issue.value.body }];
  const pull = s.pulls.get(n);
  return pull.ok ? [{ ...pullItem(pull.value), body: pull.value.body }] : [];
}

function issueItem(item: ForgeIssueSummary): ForgeItemSummary {
  return {
    number: item.number,
    kind: "issue",
    title: item.title,
    state: item.state,
    url: item.url,
  };
}

function pullItem(item: PullRequest): ForgeItemSummary {
  return {
    number: item.number,
    kind: "pull-request",
    title: item.title,
    state: item.state,
    url: item.url,
  };
}

function summary(issue: ForgeIssue): ForgeIssueSummary {
  return {
    number: issue.number,
    title: issue.title,
    state: issue.state,
    labels: issue.labels,
    url: issue.url,
  };
}
