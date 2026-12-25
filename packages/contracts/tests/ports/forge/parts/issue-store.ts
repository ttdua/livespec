import { domainError, type DomainError } from "../../../../src/kernel/errors.ts";
import { err, ok, type Result } from "../../../../src/kernel/result.ts";
import type {
  ForgeComment,
  ForgeErrorCode,
  ForgeIssue,
  ForgeLabel,
  NewIssue,
} from "../../../../src/ports/forge/port.ts";

type IssueRecord = {
  number: number;
  title: string;
  body: string;
  state: "open" | "closed";
  labels: string[];
  comments: ForgeComment[];
};

type R<T> = Result<T, DomainError<ForgeErrorCode>>;

const DEFAULT_LABEL_COLOR = "ededed";

/** Issues, labels and comments of one repository. Stored bodies are final (marker already applied). */
export class IssueStore {
  readonly #issues = new Map<number, IssueRecord>();
  readonly #labels = new Map<string, ForgeLabel>();
  readonly #nextNumber: () => number;
  readonly #url: (n: number) => string;

  constructor(nextNumber: () => number, url: (n: number) => string) {
    this.#nextNumber = nextNumber;
    this.#url = url;
  }

  create(issue: NewIssue, body: string): ForgeIssue {
    const record: IssueRecord = {
      number: this.#nextNumber(),
      title: issue.title,
      body,
      state: "open",
      labels: [],
      comments: [],
    };
    this.#issues.set(record.number, record);
    for (const name of issue.labels ?? []) this.#attach(record, name);
    return this.#view(record);
  }

  has(n: number): boolean {
    return this.#issues.has(n);
  }

  get(n: number): R<ForgeIssue> {
    const record = this.#issues.get(n);
    return record === undefined ? err(notFound(n)) : ok(this.#view(record));
  }

  /** Inserts an issue at a fixed number, for fixtures. */
  seed(number: number, title: string, state: "open" | "closed"): void {
    this.#issues.set(number, { number, title, body: "", state, labels: [], comments: [] });
  }

  setState(n: number, state: "open" | "closed"): void {
    const record = this.#issues.get(n);
    if (record !== undefined) record.state = state;
  }

  listOpen(): ForgeIssue[] {
    return [...this.#issues.values()].filter((i) => i.state === "open").map((i) => this.#view(i));
  }

  /** Case-insensitive substring match on title and body. */
  search(text: string): ForgeIssue[] {
    const needle = text.toLowerCase();
    return [...this.#issues.values()]
      .filter(
        (i) => i.title.toLowerCase().includes(needle) || i.body.toLowerCase().includes(needle),
      )
      .map((i) => this.#view(i));
  }

  ensureLabel(label: ForgeLabel): void {
    this.#labels.set(label.name, { ...label });
  }

  labelNames(): string[] {
    return [...this.#labels.keys()];
  }

  addLabels(n: number, names: readonly string[]): R<void> {
    const record = this.#issues.get(n);
    if (record === undefined) return err(notFound(n));
    for (const name of names) this.#attach(record, name);
    return ok(undefined);
  }

  removeLabel(n: number, name: string): R<void> {
    const record = this.#issues.get(n);
    if (record === undefined) return err(notFound(n));
    record.labels = record.labels.filter((l) => l !== name);
    return ok(undefined);
  }

  addComment(n: number, comment: ForgeComment): R<ForgeComment> {
    const record = this.#issues.get(n);
    if (record === undefined) return err(notFound(n));
    record.comments.push(comment);
    return ok(structuredClone(comment));
  }

  close(n: number): R<void> {
    const record = this.#issues.get(n);
    if (record === undefined) return err(notFound(n));
    record.state = "closed";
    return ok(undefined);
  }

  #attach(record: IssueRecord, name: string): void {
    if (!this.#labels.has(name)) this.#labels.set(name, { name, color: DEFAULT_LABEL_COLOR });
    if (!record.labels.includes(name)) record.labels.push(name);
  }

  #view(record: IssueRecord): ForgeIssue {
    return structuredClone({ ...record, url: this.#url(record.number) });
  }
}

function notFound(n: number): DomainError<"not-found"> {
  return domainError("not-found", `issue ${n} not found`);
}
