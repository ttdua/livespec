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

export type GiteaForgeOptions = {
  readonly connection: Connection;
  readonly marker: string;
  readonly tokens: TokenSource;
  readonly knownTokens: KnownTokens;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly tracer: Tracer;
  readonly fetch?: FetchFn;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly timeoutMs?: number;
};

export type GiteaRequest = {
  readonly op: string;
  readonly method: "GET" | "POST" | "PATCH" | "DELETE";
  /** Already encoded. */
  readonly path: string;
  readonly query?: Readonly<Record<string, string>>;
  readonly body?: unknown;
  /** A status listed here is returned as an answer instead of a failure. */
  readonly expect?: readonly number[];
};

export type GiteaAnswer<T> = {
  readonly status: number;
  readonly headers: Headers;
  /** `undefined` for an empty body. */
  readonly body: T;
};

export interface GiteaHttp {
  request<T>(r: GiteaRequest): Async<GiteaAnswer<T>, ForgeErrorCode>;
  all<T>(
    r: GiteaRequest,
    opts: {
      readonly atCap: "truncate" | "fail";
      readonly items?: (body: unknown) => readonly T[];
    },
  ): Async<readonly T[], ForgeErrorCode>;
}

/** The API root of a Gitea base URL: one `/` between the parts. */
export const giteaApiBase = (baseUrl: string): string => `${baseUrl.replace(/\/+$/, "")}/api/v1`;

const MAX_PAGES = 10;
const PAGE_SIZE = "50";
const DEFAULT_TIMEOUT_MS = 30_000;

function buildUrl(base: string, r: GiteaRequest, query = r.query): string {
  const search = query === undefined ? "" : `?${new URLSearchParams(query).toString()}`;
  return `${base}${r.path}${search}`;
}

/** The Gitea REST transport: auth, retries, failures and base-URL pagination. */
export function createGiteaHttp(opts: Omit<GiteaForgeOptions, "marker" | "tracer">): GiteaHttp {
  const baseUrl = opts.connection.baseUrl;
  if (baseUrl === undefined) {
    throw new Error(`Gitea connection ${opts.connection.ref} has no base URL`);
  }
  const base = giteaApiBase(baseUrl);
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const sleep = opts.sleep ?? ((ms: number) => Bun.sleep(ms));

  /** One attempt. A thrown `fetch` (network, timeout, refused redirect) is `ok: false`. */
  async function send(r: GiteaRequest, url: string, token: string): Promise<SendOutcome> {
    const doFetch = opts.fetch ?? globalThis.fetch;
    const headers: Record<string, string> = {
      Authorization: `token ${token}`,
      Accept: "application/json",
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

  const { fail, answer, itemsOf } = createExchange<GiteaRequest>({
    label: "Gitea",
    logName: "gitea request",
    connection: opts.connection,
    tokens: opts.tokens,
    knownTokens: opts.knownTokens,
    clock: opts.clock,
    logger: opts.logger,
    sleep,
    send,
  });

  /** Pages are built on the API root; `Link` only tells whether another page exists. */
  async function all<T>(
    r: GiteaRequest,
    page: {
      readonly atCap: "truncate" | "fail";
      readonly items?: (body: unknown) => readonly T[];
    },
  ): Async<readonly T[], ForgeErrorCode> {
    const request: GiteaRequest = { ...r, expect: undefined };
    const collected: T[] = [];
    for (let n = 1; ; n++) {
      const query = { ...r.query, limit: PAGE_SIZE, page: String(n) };
      const res = await answer<unknown>(request, buildUrl(base, r, query));
      if (!res.ok) return res;
      const items = itemsOf(r, res.value.body, page.items);
      if (!items.ok) return items;
      collected.push(...items.value);
      if (nextLink(res.value.headers) === undefined) break;
      if (n >= MAX_PAGES) {
        if (page.atCap === "truncate") break;
        return fail("unavailable", `Gitea ${r.op} has more than ${MAX_PAGES} pages`);
      }
    }
    return ok(collected);
  }

  return {
    request: <T>(r: GiteaRequest) => answer<T>(r, buildUrl(base, r)),
    all,
  };
}
