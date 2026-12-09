import {
  domainError,
  err,
  ok,
  type Async,
  type Clock,
  type DomainError,
  type ForgeErrorCode,
  type Logger,
  type Result,
  type Tracer,
} from "@livespec/contracts";
import type { Connection } from "../domain/account.ts";
import type { KnownTokens } from "../domain/known-tokens.ts";
import { redactTokens } from "../domain/redact.ts";
import type { TokenSource } from "../services/token-source.ts";
import { rateLimitWaitMs, SHORT_WAIT_MS, statusCode } from "./errors.ts";

export type FetchFn = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export type GithubForgeOptions = {
  readonly connection: Connection;
  readonly marker: string;
  readonly tokens: TokenSource;
  readonly knownTokens: KnownTokens;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly tracer: Tracer;
  readonly fetch?: FetchFn;
  readonly apiBase?: (host: string) => string;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly timeoutMs?: number;
};

export type GithubRequest = {
  readonly op: string;
  readonly method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  /** Already encoded. */
  readonly path: string;
  readonly query?: Readonly<Record<string, string>>;
  readonly body?: unknown;
  /** A status listed here is returned as an answer instead of a failure. */
  readonly expect?: readonly number[];
};

export type GithubAnswer<T> = {
  readonly status: number;
  readonly headers: Headers;
  /** `undefined` for an empty body. */
  readonly body: T;
};

export interface GithubHttp {
  request<T>(r: GithubRequest): Async<GithubAnswer<T>, ForgeErrorCode>;
  all<T>(
    r: GithubRequest,
    opts: {
      readonly atCap: "truncate" | "fail";
      readonly items?: (body: unknown) => readonly T[];
    },
  ): Async<readonly T[], ForgeErrorCode>;
}

export const githubApiBase = (host: string): string =>
  host === "github.com" ? "https://api.github.com" : `https://${host}/api/v3`;

export const MAX_PAGES = 10;
const DEFAULT_TIMEOUT_MS = 30_000;
const API_VERSION = "2022-11-28";

type Failure = DomainError<ForgeErrorCode>;
type Raw = { readonly status: number; readonly headers: Headers; readonly text: string };
type SendOutcome = { readonly ok: true; readonly raw: Raw } | { readonly ok: false };
/** What to do after an attempt. */
type Verdict =
  | { readonly kind: "done" }
  | { readonly kind: "refresh" }
  | { readonly kind: "wait"; readonly ms: number }
  | { readonly kind: "fail"; readonly code: ForgeErrorCode; readonly hint?: string };
type RetryState = { readonly refreshed: boolean; readonly waited: boolean };

const isSuccess = (status: number): boolean => status >= 200 && status < 300;

/** Retry policy: one token refresh on 401 and one short rate-limit wait. */
function decide(raw: Raw, expect: readonly number[], state: RetryState, now: Date): Verdict {
  if (isSuccess(raw.status) || expect.includes(raw.status)) return { kind: "done" };
  if (raw.status === 401) {
    return state.refreshed ? { kind: "fail", code: "unauthorized" } : { kind: "refresh" };
  }
  const code = statusCode(raw.status, raw.headers);
  if (code !== "rate-limited") return { kind: "fail", code };
  const ms = rateLimitWaitMs(raw.headers, now);
  if (ms <= SHORT_WAIT_MS && !state.waited) return { kind: "wait", ms };
  const resetAt = new Date(now.getTime() + ms).toISOString();
  return { kind: "fail", code, hint: `retry after ${resetAt}` };
}

function nextLink(headers: Headers): string | undefined {
  const link = headers.get("link");
  if (link === null) return undefined;
  for (const part of link.split(",")) {
    const match = /<([^>]+)>\s*;\s*rel="next"/.exec(part);
    if (match?.[1] !== undefined) return match[1];
  }
  return undefined;
}

function parseJson(text: string): { readonly ok: true; readonly value: unknown } | { ok: false } {
  if (text === "") return { ok: true, value: undefined };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

function messageOf(text: string): string {
  const parsed = parseJson(text);
  if (parsed.ok && typeof parsed.value === "object" && parsed.value !== null) {
    const message = (parsed.value as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return "no message";
}

function buildUrl(base: string, r: GithubRequest): string {
  const query = r.query === undefined ? "" : `?${new URLSearchParams(r.query).toString()}`;
  return `${base}${r.path}${query}`;
}

/** Log fields of one attempt: never headers, token, query or body. */
function logFields(r: GithubRequest, attempt: number) {
  return { op: r.op, method: r.method, path: r.path, attempt };
}

function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

/** The GitHub REST transport: auth, retries, failures and pagination. */
export function createGithubHttp(opts: Omit<GithubForgeOptions, "marker" | "tracer">): GithubHttp {
  const base = (opts.apiBase ?? githubApiBase)(opts.connection.host);
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const sleep = opts.sleep ?? ((ms: number) => Bun.sleep(ms));
  const log = opts.logger;

  const fail = (code: ForgeErrorCode, message: string): Awaited<Async<never, ForgeErrorCode>> =>
    err(domainError(code, redactTokens(message, opts.knownTokens.list())));

  /** One attempt. A thrown `fetch` (network, timeout, refused redirect) is `ok: false`. */
  async function send(r: GithubRequest, url: string, token: string): Promise<SendOutcome> {
    const doFetch = opts.fetch ?? globalThis.fetch;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": API_VERSION,
    };
    const init: RequestInit = {
      method: r.method,
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    };
    if (r.body !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(r.body);
    }
    try {
      const res = await doFetch(url, init);
      return {
        ok: true,
        raw: { status: res.status, headers: res.headers, text: await res.text() },
      };
    } catch {
      return { ok: false };
    }
  }

  /** Sends until the retry policy is done. At most three sends. */
  async function exchange(r: GithubRequest, url: string): Async<Raw, ForgeErrorCode> {
    const first = await opts.tokens.token(opts.connection);
    if (!first.ok) return err(first.error);
    let token = first.value;
    let state: RetryState = { refreshed: false, waited: false };
    for (let attempt = 1; ; attempt++) {
      const sent = await send(r, url, token);
      if (!sent.ok) {
        log.debug("github request", { ...logFields(r, attempt) });
        return fail("unavailable", `GitHub ${r.op} could not reach the API`);
      }
      const raw = sent.raw;
      log.debug("github request", { ...logFields(r, attempt), status: raw.status });
      const verdict = decide(raw, r.expect ?? [], state, opts.clock.now());
      if (verdict.kind === "done") return ok(raw);
      if (verdict.kind === "fail") {
        const hint = verdict.hint === undefined ? "" : ` (${verdict.hint})`;
        return fail(
          verdict.code,
          `GitHub ${r.op} answered ${raw.status}: ${messageOf(raw.text)}${hint}`,
        );
      }
      if (verdict.kind === "wait") {
        state = { ...state, waited: true };
        await sleep(verdict.ms);
      } else {
        state = { ...state, refreshed: true };
        const fresh = await opts.tokens.fresh(opts.connection);
        if (!fresh.ok) return err(fresh.error);
        token = fresh.value;
      }
    }
  }

  async function answer<T>(r: GithubRequest, url: string): Async<GithubAnswer<T>, ForgeErrorCode> {
    const raw = await exchange(r, url);
    if (!raw.ok) return raw;
    const parsed = parseJson(raw.value.text);
    if (!parsed.ok)
      return fail("unavailable", `GitHub ${r.op} answered ${raw.value.status} without JSON`);
    return ok({ status: raw.value.status, headers: raw.value.headers, body: parsed.value as T });
  }

  function itemsOf<T>(
    r: GithubRequest,
    body: unknown,
    pick: ((body: unknown) => readonly T[]) | undefined,
  ): Result<readonly T[], Failure> {
    try {
      const items: unknown = pick === undefined ? body : pick(body);
      if (Array.isArray(items)) return ok(items as readonly T[]);
    } catch {
      // falls through to the failure below
    }
    return err(domainError("unavailable", `GitHub ${r.op} answered an unexpected list shape`));
  }

  async function all<T>(
    r: GithubRequest,
    page: {
      readonly atCap: "truncate" | "fail";
      readonly items?: (body: unknown) => readonly T[];
    },
  ): Async<readonly T[], ForgeErrorCode> {
    const request: GithubRequest = {
      ...r,
      query: { per_page: "100", ...r.query },
      expect: undefined,
    };
    const collected: T[] = [];
    let url: string | undefined = buildUrl(base, request);
    for (let n = 1; url !== undefined; n++) {
      const res = await answer<unknown>(request, url);
      if (!res.ok) return res;
      const items = itemsOf(r, res.value.body, page.items);
      if (!items.ok) return items;
      collected.push(...items.value);
      const next = nextLink(res.value.headers);
      if (next === undefined) break;
      if (!sameOrigin(next, base)) {
        return fail("unavailable", `GitHub ${r.op} paginated to another origin`);
      }
      if (n >= MAX_PAGES) {
        if (page.atCap === "truncate") break;
        return fail("unavailable", `GitHub ${r.op} has more than ${MAX_PAGES} pages`);
      }
      url = next;
    }
    return ok(collected);
  }

  return {
    request: <T>(r: GithubRequest) => answer<T>(r, buildUrl(base, r)),
    all,
  };
}
