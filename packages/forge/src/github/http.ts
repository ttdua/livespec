import * as v from "valibot";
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
import { GraphqlErrorSchema, type GraphqlError } from "./graphql.ts";
import type { TokenSource } from "../services/token-source.ts";
import type { FetchFn } from "../rest/fetch.ts";
import { createExchange, type Expected, type RestAnswer, type SendOutcome } from "../rest/retry.ts";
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
  /** The GraphQL endpoint of a host; defaults to `githubGraphqlUrl`. */
  readonly graphqlUrl?: (host: string) => string;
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
};

export type GithubAnswer<T, E = never> = RestAnswer<T, E>;

/** What `all` reads from every page: the schema turns a page body into its items. */
export type GithubPage<T> = {
  readonly atCap: "truncate" | "fail";
  /** Statuses of the first page that answer an empty list; on a later page they fail. */
  readonly emptyOn?: readonly number[];
  readonly schema: v.GenericSchema<unknown, readonly T[]>;
};

export interface GithubHttp {
  /** A body that does not satisfy its schema is `unavailable`. */
  request: <T, E = never>(
    r: GithubRequest,
    schema: v.GenericSchema<unknown, T>,
    expected?: Expected<E>,
  ) => Async<GithubAnswer<T, E>, ForgeErrorCode>;
  all: <T>(r: GithubRequest, page: GithubPage<T>) => Async<readonly T[], ForgeErrorCode>;
  /**
   * Posts a GraphQL query. An answer with `errors` is returned, not failed; a `data` that does
   * not satisfy its schema is `unavailable`.
   */
  graphql: <T>(
    r: GraphqlRequest,
    data: v.GenericSchema<unknown, T>,
  ) => Async<GraphqlAnswer<T>, ForgeErrorCode>;
}

export type GraphqlRequest = {
  readonly op: string;
  readonly query: string;
  readonly variables: Readonly<Record<string, unknown>>;
};

export type GraphqlAnswer<T> = {
  readonly data: T | null;
  readonly errors: readonly GraphqlError[];
};

export const githubApiBase = (host: string): string =>
  host === "github.com" ? "https://api.github.com" : `https://${host}/api/v3`;

export const githubGraphqlUrl = (host: string): string =>
  host === "github.com" ? "https://api.github.com/graphql" : `https://${host}/api/graphql`;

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
  const graphqlUrl = (opts.graphqlUrl ?? githubGraphqlUrl)(opts.connection.host);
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

  const { fail, answer } = createExchange<GithubRequest>({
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
    page: GithubPage<T>,
  ): Async<readonly T[], ForgeErrorCode> {
    const request: GithubRequest = { ...r, query: { per_page: "100", ...r.query } };
    const collected: T[] = [];
    let url = buildUrl(base, request);
    for (let n = 1; ; n++) {
      const empty =
        n === 1 && page.emptyOn !== undefined
          ? { statuses: page.emptyOn, schema: v.unknown() }
          : undefined;
      const res = await answer(request, url, page.schema, empty);
      if (!res.ok) return res;
      if (res.value.kind === "expected") return ok([]);
      collected.push(...res.value.body);
      const next = nextLink(res.value.headers);
      if (next === undefined) return ok(collected);
      if (!sameOrigin(next, base)) {
        return fail("unavailable", `GitHub ${r.op} paginated to another origin`);
      }
      if (n >= MAX_PAGES) {
        if (page.atCap === "truncate") return ok(collected);
        return fail("unavailable", `GitHub ${r.op} has more than ${MAX_PAGES} pages`);
      }
      url = next;
    }
  }

  async function graphql<T>(
    { op, query, variables }: GraphqlRequest,
    data: v.GenericSchema<unknown, T>,
  ): Async<GraphqlAnswer<T>, ForgeErrorCode> {
    const res = await answer(
      { op, method: "POST", path: "/graphql", body: { query, variables } },
      graphqlUrl,
      v.object({
        data: v.optional(v.nullable(data), null),
        errors: v.optional(v.array(GraphqlErrorSchema), []),
      }),
    );
    return res.ok ? ok(res.value.body) : res;
  }

  return {
    request: (r, schema, expected) => answer(r, buildUrl(base, r), schema, expected),
    all,
    graphql,
  };
}
