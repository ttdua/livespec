import * as v from "valibot";
import { redactTokens } from "../../src/domain/redact.ts";
import type { FetchFn } from "../../src/rest/fetch.ts";

const KEPT_HEADERS = [
  "link",
  "retry-after",
  "x-ratelimit-remaining",
  "x-ratelimit-reset",
  "x-total-count",
  "content-type",
] as const;
const REDACTED_EMAIL = "redacted@example.invalid";
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const ALLOWED_EMAIL = /^redacted@example\.invalid$|^git@github\.com$|@users\.noreply\.github\.com$/;

export const CassetteMetaSchema = v.object({
  repo: v.string(),
  host: v.string(),
  user: v.string(),
  runId: v.string(),
  baseBranch: v.string(),
});
export type CassetteMeta = v.InferOutput<typeof CassetteMetaSchema>;

export const ExchangeSchema = v.object({
  request: v.object({ method: v.string(), path: v.string(), body: v.optional(v.unknown()) }),
  response: v.object({
    status: v.number(),
    headers: v.record(v.string(), v.string()),
    body: v.optional(v.unknown()),
  }),
});
export type Exchange = v.InferOutput<typeof ExchangeSchema>;

export type Cassette<M extends CassetteMeta = CassetteMeta> = {
  readonly version: 1;
  readonly meta: M;
  readonly exchanges: readonly Exchange[];
};

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, item]) => [k, sortKeys(item)]),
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
export function replayFetch(c: Cassette<CassetteMeta>): FetchFn {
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

/** Whether a URL in `text` has a `token` parameter that was not redacted. */
export const hasUrlToken = (text: string): boolean => /[?&]token=(?!\*\*\*)/.test(text);

/** Addresses in `text` that a committed cassette must not hold. */
export function strayEmails(text: string): string[] {
  // In JSON text the letter of an escaped line break would read as part of the address.
  const unescaped = text.replaceAll(/\\[nrt]/g, " ");
  return (unescaped.match(EMAIL) ?? []).filter((e) => !ALLOWED_EMAIL.test(e));
}

/** Redacts every `email` value and every address inside any other string, at any depth. */
export function scrubEmails(value: unknown): unknown {
  if (typeof value === "string") {
    return value.replace(EMAIL, (e) => (ALLOWED_EMAIL.test(e) ? e : REDACTED_EMAIL));
  }
  if (Array.isArray(value)) return value.map(scrubEmails);
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([k, item]) => [
        k,
        k === "email" ? REDACTED_EMAIL : scrubEmails(item),
      ]),
    );
  }
  return value;
}

export type RecordingOptions<M extends CassetteMeta> = {
  readonly meta: M;
  readonly tokens: () => readonly string[];
  /** Forge-specific cleanup applied to each exchange when the cassette is read. */
  readonly hygiene: (ex: Exchange) => Exchange;
  /** Record mode: pause after each non-GET answer so eventually consistent lists catch up. */
  readonly settleWritesMs?: number;
  readonly sleep?: (ms: number) => Promise<void>;
};

/** Wraps `inner` and records each exchange. No request header is stored. */
export function recordingFetch<M extends CassetteMeta>(
  inner: FetchFn,
  options: RecordingOptions<M>,
): { fetch: FetchFn; cassette(): Cassette<M> } {
  const { meta, tokens, hygiene } = options;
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
      const metaJson = JSON.stringify(meta);
      if (redactTokens(metaJson, tokens()) !== metaJson) {
        throw new Error("cassette meta contains a token");
      }
      const exchangesJson = JSON.stringify(exchanges.map(hygiene));
      const redacted = v.parse(
        v.array(ExchangeSchema),
        JSON.parse(redactTokens(exchangesJson, tokens())),
      );
      return { version: 1, meta, exchanges: redacted };
    },
  };
}

/** Reads a cassette; a file that does not match the schemas fails naming the path. */
export async function loadCassette<M extends CassetteMeta = CassetteMeta>(
  path: string,
  meta: v.GenericSchema<unknown, M>,
): Promise<Cassette<M>> {
  const parsed = v.safeParse(
    v.object({ version: v.literal(1), meta, exchanges: v.array(ExchangeSchema) }),
    await Bun.file(path).json(),
  );
  if (!parsed.success) throw new Error(`corrupt cassette ${path}: ${v.summarize(parsed.issues)}`);
  return parsed.output;
}

export async function saveCassette(path: string, c: Cassette<CassetteMeta>): Promise<void> {
  await Bun.write(path, `${JSON.stringify(c, null, 2)}\n`);
}
