import {
  ok,
  type Async,
  type Clock,
  type ForgeErrorCode,
  type Logger,
  type Tracer,
} from "@livespec/contracts";
import type { Connection } from "../domain/account.ts";
import type { KnownTokens } from "../domain/known-tokens.ts";
import type { TokenSource } from "../services/token-source.ts";
import type { FetchFn } from "../rest/fetch.ts";
import { createExchange, type SendOutcome } from "../rest/retry.ts";
import { nextLink } from "../rest/links.ts";

export type { FetchFn };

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

function buildUrl(base: string, r: GithubRequest): string {
  const query = r.query === undefined ? "" : `?${new URLSearchParams(r.query).toString()}`;
  return `${base}${r.path}${query}`;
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

  const { fail, answer, itemsOf } = createExchange<GithubRequest>({
    label: "GitHub",
    logName: "github request",
    connection: opts.connection,
    tokens: opts.tokens,
    knownTokens: opts.knownTokens,
    clock: opts.clock,
    logger: opts.logger,
    sleep,
    send,
  });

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
