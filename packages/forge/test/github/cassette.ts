import { redactTokens } from "../../src/domain/redact.ts";
import type { FetchFn } from "../../src/github/http.ts";

const KEPT_HEADERS = [
  "link",
  "retry-after",
  "x-ratelimit-remaining",
  "x-ratelimit-reset",
  "content-type",
] as const;
const REDACTED_EMAIL = "redacted@example.invalid";

export type Cassette = {
  readonly version: 1;
  readonly meta: {
    readonly repo: string;
    readonly host: string;
    readonly user: string;
    readonly runId: string;
    readonly baseBranch: string;
  };
  readonly exchanges: readonly Exchange[];
};

export type Exchange = {
  readonly request: { readonly method: string; readonly path: string; readonly body?: unknown };
  readonly response: {
    readonly status: number;
    readonly headers: Readonly<Record<string, string>>;
    readonly body?: unknown;
  };
};

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, sortKeys(v)]),
    );
  }
  return value;
}

/** Method + path (with query) + canonical JSON body. */
function keyOf(method: string, path: string, body: unknown): string {
  const canonical = body === undefined ? "" : JSON.stringify(sortKeys(body));
  return `${method} ${path} ${canonical}`;
}

function pathOf(input: string | URL | Request): string {
  const url = new URL(input instanceof Request ? input.url : String(input));
  return `${url.pathname}${url.search}`;
}

function parseBody(text: string): unknown {
  if (text === "") return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

type Sent = { method: string; headers: Headers; body: string | undefined };

/** Method, headers and body from `init`, falling back to `input` when it is a `Request`. */
async function sentOf(input: string | URL | Request, init?: RequestInit): Promise<Sent> {
  const req = input instanceof Request ? input : undefined;
  const headers = new Headers(req?.headers);
  new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
  const body =
    typeof init?.body === "string"
      ? init.body
      : req !== undefined && req.body !== null
        ? await req.clone().text()
        : undefined;
  return { method: init?.method ?? req?.method ?? "GET", headers, body };
}

/** Serves recorded exchanges: FIFO per key; unknown or exhausted key throws. */
export function replayFetch(c: Cassette): FetchFn {
  const queues = new Map<string, Exchange[]>();
  for (const ex of c.exchanges) {
    const key = keyOf(ex.request.method, ex.request.path, ex.request.body);
    queues.set(key, [...(queues.get(key) ?? []), ex]);
  }
  return async (input, init) => {
    const sent = await sentOf(input, init);
    const method = sent.method;
    const path = pathOf(input);
    if (!sent.headers.has("authorization")) {
      throw new Error(`replay: ${method} ${path} has no Authorization header`);
    }
    const body = sent.body === undefined ? undefined : parseBody(sent.body);
    const next = queues.get(keyOf(method, path, body))?.shift();
    if (next === undefined) {
      throw new Error(`replay: no recorded exchange left for ${method} ${path}`);
    }
    const res = next.response;
    const payload =
      res.body === undefined
        ? null
        : typeof res.body === "string"
          ? res.body
          : JSON.stringify(res.body);
    const nullBody = res.status === 204 || res.status === 205 || res.status === 304;
    return new Response(nullBody ? null : payload, { status: res.status, headers: res.headers });
  };
}

function scrubEmails(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(scrubEmails);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, k === "email" ? REDACTED_EMAIL : scrubEmails(v)]),
    );
  }
  return value;
}

function keepOnlyRepo(body: unknown, repo: string): unknown {
  if (!Array.isArray(body)) return body;
  return body.filter((r) => (r as { full_name?: unknown } | null)?.full_name === repo);
}

function hygiene(ex: Exchange, repo: string): Exchange {
  const path = ex.request.path.split("?")[0];
  const body = path === "/user/repos" ? keepOnlyRepo(ex.response.body, repo) : ex.response.body;
  const response = { ...ex.response, ...(body === undefined ? {} : { body: scrubEmails(body) }) };
  return { request: ex.request, response };
}

/** Wraps `inner` and records each exchange. No request header is stored. */
export function recordingFetch(
  inner: FetchFn,
  meta: Cassette["meta"],
  tokens: () => readonly string[],
  options: {
    /** Record mode: pause after each non-GET answer so GitHub's eventually consistent lists catch up. */
    readonly settleWritesMs?: number;
    readonly sleep?: (ms: number) => Promise<void>;
  } = {},
): { fetch: FetchFn; cassette(): Cassette } {
  const settleMs = options.settleWritesMs ?? 0;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const exchanges: Exchange[] = [];
  const fetch: FetchFn = async (input, init) => {
    const sent = await sentOf(input, init);
    const res = await inner(input, init);
    const scrub = (text: string): string => redactTokens(text, tokens());
    const text = scrub(await res.clone().text());
    const headers: Record<string, string> = {};
    for (const name of KEPT_HEADERS) {
      const value = res.headers.get(name);
      if (value !== null) headers[name] = value;
    }
    const reqBody = sent.body === undefined ? undefined : parseBody(scrub(sent.body));
    const resBody = parseBody(text);
    exchanges.push({
      request: {
        method: sent.method,
        path: pathOf(input),
        ...(reqBody === undefined ? {} : { body: reqBody }),
      },
      response: {
        status: res.status,
        headers,
        ...(resBody === undefined ? {} : { body: resBody }),
      },
    });
    if (settleMs > 0 && sent.method !== "GET") await sleep(settleMs);
    return res;
  };
  return {
    fetch,
    cassette: () => {
      const cleaned: Cassette = {
        version: 1,
        meta,
        exchanges: exchanges.map((ex) => hygiene(ex, meta.repo)),
      };
      return JSON.parse(redactTokens(JSON.stringify(cleaned), tokens())) as Cassette;
    },
  };
}

export async function loadCassette(path: string): Promise<Cassette> {
  return (await Bun.file(path).json()) as Cassette;
}

export async function saveCassette(path: string, c: Cassette): Promise<void> {
  await Bun.write(path, `${JSON.stringify(c, null, 2)}\n`);
}
