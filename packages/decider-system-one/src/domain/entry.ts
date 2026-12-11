import { domainError, err, ok, type DomainError, type Result } from "@livespec/contracts";

export type DeciderStrategy = "ordered" | "round-robin" | "random";

export type DeciderEntry = {
  readonly id: string;
  readonly url: string;
  readonly model: string;
  readonly keyEnv: string;
  readonly timeoutMs: number;
  readonly enabled: boolean;
  readonly position: number;
};

export type EntryDraft = Omit<DeciderEntry, "position" | "enabled"> & {
  readonly enabled?: boolean;
};

export type EntryIssue = {
  readonly field: "id" | "url" | "model" | "keyEnv" | "timeoutMs";
  readonly message: string;
};

export type InvalidEntry = DomainError<"invalid-entry"> & {
  readonly issues: readonly EntryIssue[];
};

export type EntryError = InvalidEntry | DomainError<"entry-exists"> | DomainError<"not-found">;

const RESERVED_ID = "rules";
const KEY_ENV = /^[A-Za-z_][A-Za-z0-9_]*$/;
const LOOPBACK_NAMES = new Set(["localhost", "[::1]"]);
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function isLoopbackHost(host: string): boolean {
  if (LOOPBACK_NAMES.has(host)) return true;
  const m = IPV4.exec(host);
  if (m === null) return false;
  const octets = m.slice(1).map(Number);
  return octets[0] === 127 && octets.every((o) => o <= 255);
}

function urlIssue(raw: string): string | undefined {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "must be a valid URL";
  }
  if (url.username !== "" || url.password !== "") return "must not contain credentials";
  if (url.protocol === "https:") return undefined;
  if (url.protocol === "http:" && isLoopbackHost(url.hostname)) return undefined;
  return "must be HTTPS or a loopback address";
}

function collectIssues(draft: EntryDraft): EntryIssue[] {
  const issues: EntryIssue[] = [];
  const add = (field: EntryIssue["field"], message: string) => issues.push({ field, message });
  if (draft.id.trim() === "") add("id", "must not be empty");
  // `rules` is the built-in last fallback; compared case-insensitively after trim.
  else if (draft.id.trim().toLowerCase() === RESERVED_ID) add("id", "is reserved");
  const url = urlIssue(draft.url);
  if (url !== undefined) add("url", url);
  if (draft.model.trim() === "") add("model", "must not be empty");
  if (!KEY_ENV.test(draft.keyEnv)) add("keyEnv", "must be a valid environment variable name");
  if (!Number.isInteger(draft.timeoutMs) || draft.timeoutMs <= 0) {
    add("timeoutMs", "must be a positive integer");
  }
  return issues;
}

export function validateEntry(draft: EntryDraft): Result<EntryDraft, EntryError> {
  const issues = collectIssues(draft);
  if (issues.length === 0) return ok(draft);
  const summary = issues.map((i) => `${i.field} ${i.message}`).join("; ");
  return err({ ...domainError("invalid-entry", `invalid entry: ${summary}`), issues });
}
