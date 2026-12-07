import { domainError, type DomainError } from "../../../kernel/errors.ts";
import { err, ok, type Result } from "../../../kernel/result.ts";
import type {
  CheckRun,
  CheckSummary,
  ForgeComment,
  ForgeErrorCode,
  MergeResult,
  NewPullRequest,
  PullRequest,
  PullRequestPatch,
} from "../port.ts";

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
};

type R<T> = Result<T, DomainError<ForgeErrorCode>>;

/** Pull requests and checks of one repository. Stored bodies are final (marker already applied). */
export class PullStore {
  readonly #pulls = new Map<number, PullRecord>();
  readonly #nextNumber: () => number;
  readonly #url: (n: number) => string;
  readonly #branchHead: (branch: string) => string | undefined;

  constructor(
    nextNumber: () => number,
    url: (n: number) => string,
    branchHead: (branch: string) => string | undefined,
  ) {
    this.#nextNumber = nextNumber;
    this.#url = url;
    this.#branchHead = branchHead;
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

  /** `none` without runs, else `failure` > `pending` > `success`. */
  checks(n: number): R<CheckSummary> {
    const record = this.#pulls.get(n);
    if (record === undefined) return err(notFound(n));
    const runs = record.checks;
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

  squashMerge(n: number, expectedHeadSha: string): R<MergeResult> {
    const record = this.#pulls.get(n);
    if (record === undefined) return err(notFound(n));
    if (record.state !== "open")
      return err(domainError("conflict", `pull request ${n} is not open`));
    if (record.headSha !== expectedHeadSha) {
      return err(domainError("conflict", `head of pull request ${n} moved`));
    }
    record.state = "merged";
    return ok({ sha: `squash-${n}` });
  }

  #view(record: PullRecord): PullRequest {
    const { checks: _checks, ...rest } = record;
    return structuredClone({ ...rest, url: this.#url(record.number) });
  }
}

function notFound(n: number): DomainError<"not-found"> {
  return domainError("not-found", `pull request ${n} not found`);
}
