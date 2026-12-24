import { domainError, type DomainError } from "../../../../src/kernel/errors.ts";
import { err, ok, type Result } from "../../../../src/kernel/result.ts";
import type {
  CheckRun,
  CheckSummary,
  ForgeComment,
  ForgeErrorCode,
  MergeResult,
  NewPullRequest,
  PullRequest,
  PullRequestPatch,
} from "../../../../src/ports/forge/port.ts";

type PullRecord = {
  number: number;
  title: string;
  body: string;
  head: string;
  base: string;
  headSha: string;
  state: "open" | "closed" | "merged";
  comments: ForgeComment[];
  checks: CheckRun[];
  fromFork?: true;
};

type R<T> = Result<T, DomainError<ForgeErrorCode>>;

/** Pull requests and checks of one repository. Stored bodies are final (marker already applied). */
export class PullStore {
  readonly #pulls = new Map<number, PullRecord>();
  readonly #nextNumber: () => number;
  readonly #url: (n: number) => string;
  readonly #branchHead: (branch: string) => string | undefined;
  readonly #requiredChecks: (base: string) => readonly string[];

  constructor(
    nextNumber: () => number,
    url: (n: number) => string,
    branchHead: (branch: string) => string | undefined,
    requiredChecks: (base: string) => readonly string[] = () => [],
  ) {
    this.#nextNumber = nextNumber;
    this.#url = url;
    this.#branchHead = branchHead;
    this.#requiredChecks = requiredChecks;
  }

  create(pr: NewPullRequest, body: string): R<PullRequest> {
    const headSha = this.#branchHead(pr.head);
    if (headSha === undefined) {
      return err(domainError("invalid", `unknown head branch ${pr.head}`));
    }
    const record: PullRecord = {
      number: this.#nextNumber(),
      title: pr.title,
      body,
      head: pr.head,
      base: pr.base,
      headSha,
      state: "open",
      comments: [],
      checks: [],
    };
    this.#pulls.set(record.number, record);
    return ok(this.#view(record));
  }

  /** Inserts an open pull request whose head branch is in a fork; returns its number. */
  createFromFork(pr: NewPullRequest): number {
    const number = this.#nextNumber();
    this.#pulls.set(number, {
      number,
      title: pr.title,
      body: pr.body,
      head: pr.head,
      base: pr.base,
      headSha: `fork-sha-${number}`,
      state: "open",
      comments: [],
      checks: [],
      fromFork: true,
    });
    return number;
  }

  /** Inserts a pull request at a fixed number, for fixtures. */
  seed(n: number, title: string, state: "open" | "closed" | "merged"): void {
    this.#pulls.set(n, {
      number: n,
      title,
      body: "",
      head: `seed-${n}`,
      base: "main",
      headSha: `seed-sha-${n}`,
      state,
      comments: [],
      checks: [],
    });
  }

  setState(n: number, state: "open" | "closed" | "merged"): void {
    const record = this.#pulls.get(n);
    if (record !== undefined) record.state = state;
  }

  /** Open pull requests. */
  listOpen(): PullRequest[] {
    return [...this.#pulls.values()].filter((p) => p.state === "open").map((p) => this.#view(p));
  }

  /** Case-insensitive substring match on title and body, open and closed. */
  search(text: string): PullRequest[] {
    const needle = text.toLowerCase();
    return [...this.#pulls.values()]
      .filter(
        (p) => p.title.toLowerCase().includes(needle) || p.body.toLowerCase().includes(needle),
      )
      .map((p) => this.#view(p));
  }

  has(n: number): boolean {
    return this.#pulls.has(n);
  }

  update(n: number, patch: PullRequestPatch, body: string | undefined): R<PullRequest> {
    const record = this.#pulls.get(n);
    if (record === undefined) return err(notFound(n));
    if (patch.title !== undefined) record.title = patch.title;
    if (body !== undefined) record.body = body;
    return ok(this.#view(record));
  }

  get(n: number): R<PullRequest> {
    const record = this.#pulls.get(n);
    return record === undefined ? err(notFound(n)) : ok(this.#view(record));
  }

  close(n: number): R<void> {
    const record = this.#pulls.get(n);
    if (record === undefined) return err(notFound(n));
    if (record.state === "open") record.state = "closed";
    return ok(undefined);
  }

  addComment(n: number, comment: ForgeComment): R<ForgeComment> {
    const record = this.#pulls.get(n);
    if (record === undefined) return err(notFound(n));
    record.comments.push(comment);
    return ok(structuredClone(comment));
  }

  setChecks(n: number, checks: readonly CheckRun[]): R<void> {
    const record = this.#pulls.get(n);
    if (record === undefined) return err(notFound(n));
    record.checks = structuredClone([...checks]);
    return ok(undefined);
  }

  /** Moves the head of every open pull request from `branch` of the repository. */
  moveHead(branch: string, sha: string): void {
    for (const record of this.#pulls.values()) {
      if (record.state !== "open" || record.fromFork) continue;
      if (record.head === branch) record.headSha = sha;
    }
  }

  retarget(n: number, base: string): R<void> {
    const record = this.#pulls.get(n);
    if (record === undefined) return err(notFound(n));
    record.base = base;
    return ok(undefined);
  }

  /** `none` without runs, else `failure` > `pending` > `success`. */
  checks(n: number): R<CheckSummary> {
    const record = this.#pulls.get(n);
    if (record === undefined) return err(notFound(n));
    const runs = withRequired(record.checks, this.#requiredChecks(record.base));
    const state =
      runs.length === 0
        ? "none"
        : runs.some((c) => c.state === "failure")
          ? "failure"
          : runs.some((c) => c.state === "pending")
            ? "pending"
            : "success";
    return ok({ state, checks: structuredClone(runs) });
  }

  /** Merges an open pull request whatever its head is. */
  merge(n: number): R<MergeResult> {
    const record = this.#pulls.get(n);
    if (record === undefined) return err(notFound(n));
    if (record.state !== "open")
      return err(domainError("conflict", `pull request ${n} is not open`));
    record.state = "merged";
    return ok({ sha: mergeShaOf(n) });
  }

  squashMerge(n: number, expectedHeadSha: string): R<MergeResult> {
    const record = this.#pulls.get(n);
    if (record === undefined) return err(notFound(n));
    if (record.state !== "open")
      return err(domainError("conflict", `pull request ${n} is not open`));
    if (record.headSha !== expectedHeadSha) {
      return err(domainError("conflict", `head of pull request ${n} moved`));
    }
    return this.merge(n);
  }

  #view(record: PullRecord): PullRequest {
    const { checks: _checks, ...rest } = record;
    const view = structuredClone({ ...rest, url: this.#url(record.number) });
    return record.state === "merged" ? { ...view, mergeSha: mergeShaOf(record.number) } : view;
  }
}

const mergeShaOf = (n: number): string => `squash-${n}`;

/** Marks the runs named in `required` and lists each unreported required name once as pending. */
function withRequired(runs: readonly CheckRun[], required: readonly string[]): CheckRun[] {
  const marked = runs.map((run): CheckRun =>
    required.includes(run.name) ? { ...run, required: true } : run,
  );
  const reported = new Set(runs.map((run) => run.name));
  for (const name of new Set(required)) {
    if (!reported.has(name)) marked.push({ name, state: "pending", required: true });
  }
  return marked;
}

function notFound(n: number): DomainError<"not-found"> {
  return domainError("not-found", `pull request ${n} not found`);
}
