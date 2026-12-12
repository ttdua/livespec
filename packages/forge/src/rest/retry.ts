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
} from "@livespec/contracts";
import type { Connection } from "../domain/account.ts";
import type { KnownTokens } from "../domain/known-tokens.ts";
import { redactTokens } from "../domain/redact.ts";
import type { TokenSource } from "../services/token-source.ts";
import { rateLimitWaitMs, SHORT_WAIT_MS, statusCode } from "./failures.ts";
import { messageOf, parseJson } from "./json.ts";

export type Failure = DomainError<ForgeErrorCode>;
export type Raw = { readonly status: number; readonly headers: Headers; readonly text: string };
export type SendOutcome = { readonly ok: true; readonly raw: Raw } | { readonly ok: false };
/** What to do after an attempt. */
export type Verdict =
  | { readonly kind: "done" }
  | { readonly kind: "refresh" }
  | { readonly kind: "wait"; readonly ms: number }
  | { readonly kind: "fail"; readonly code: ForgeErrorCode; readonly hint?: string };
export type RetryState = { readonly refreshed: boolean; readonly waited: boolean };

/** The part of a transport request the shared policy needs. */
export type RestRequest = {
  readonly op: string;
  readonly method: string;
  readonly path: string;
  readonly expect?: readonly number[];
};

export type RestAnswer<T> = {
  readonly status: number;
  readonly headers: Headers;
  /** `undefined` for an empty body. */
  readonly body: T;
};

const isSuccess = (status: number): boolean => status >= 200 && status < 300;

/** Retry policy: one token refresh on 401 and one short rate-limit wait. */
export function decide(raw: Raw, expect: readonly number[], state: RetryState, now: Date): Verdict {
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

export type ExchangeDeps<R extends RestRequest> = {
  /** Forge name in failure messages, e.g. "GitHub". */
  readonly label: string;
  /** Debug log message, e.g. "github request". */
  readonly logName: string;
  readonly connection: Connection;
  readonly tokens: TokenSource;
  readonly knownTokens: KnownTokens;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly sleep: (ms: number) => Promise<void>;
  /** One attempt. A thrown `fetch` is `{ ok: false }`. */
  readonly send: (r: R, url: string, token: string) => Promise<SendOutcome>;
};

export type Exchange<R extends RestRequest> = {
  fail(code: ForgeErrorCode, message: string): Awaited<Async<never, ForgeErrorCode>>;
  exchange(r: R, url: string): Async<Raw, ForgeErrorCode>;
  answer<T>(r: R, url: string): Async<RestAnswer<T>, ForgeErrorCode>;
  itemsOf<T>(
    r: R,
    body: unknown,
    pick: ((body: unknown) => readonly T[]) | undefined,
  ): Result<readonly T[], Failure>;
};

/** Log fields of one attempt: never headers, token, query or body. */
const logFields = (r: RestRequest, attempt: number) => ({
  op: r.op,
  method: r.method,
  path: r.path,
  attempt,
});

/** Retry loop, failure mapping and JSON answers shared by the REST transports. */
export function createExchange<R extends RestRequest>(deps: ExchangeDeps<R>): Exchange<R> {
  const { label, logName, logger } = deps;

  const fail = (code: ForgeErrorCode, message: string): Awaited<Async<never, ForgeErrorCode>> =>
    err(domainError(code, redactTokens(message, deps.knownTokens.list())));

  /** Sends until the retry policy is done. At most three sends. */
  async function exchange(r: R, url: string): Async<Raw, ForgeErrorCode> {
    const first = await deps.tokens.token(deps.connection);
    if (!first.ok) return err(first.error);
    let token = first.value;
    let state: RetryState = { refreshed: false, waited: false };
    for (let attempt = 1; ; attempt++) {
      const sent = await deps.send(r, url, token);
      if (!sent.ok) {
        logger.debug(logName, { ...logFields(r, attempt) });
        return fail("unavailable", `${label} ${r.op} could not reach the API`);
      }
      const raw = sent.raw;
      logger.debug(logName, { ...logFields(r, attempt), status: raw.status });
      const verdict = decide(raw, r.expect ?? [], state, deps.clock.now());
      if (verdict.kind === "done") return ok(raw);
      if (verdict.kind === "fail") {
        const hint = verdict.hint === undefined ? "" : ` (${verdict.hint})`;
        return fail(
          verdict.code,
          `${label} ${r.op} answered ${raw.status}: ${messageOf(raw.text)}${hint}`,
        );
      }
      if (verdict.kind === "wait") {
        state = { ...state, waited: true };
        await deps.sleep(verdict.ms);
      } else {
        state = { ...state, refreshed: true };
        const fresh = await deps.tokens.fresh(deps.connection);
        if (!fresh.ok) return err(fresh.error);
        token = fresh.value;
      }
    }
  }

  async function answer<T>(r: R, url: string): Async<RestAnswer<T>, ForgeErrorCode> {
    const raw = await exchange(r, url);
    if (!raw.ok) return raw;
    const parsed = parseJson(raw.value.text);
    if (!parsed.ok)
      return fail("unavailable", `${label} ${r.op} answered ${raw.value.status} without JSON`);
    // The caller names the body shape it expects; the wire gives `unknown` and TS cannot check `T`.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- generic T is an unchecked caller contract
    return ok({ status: raw.value.status, headers: raw.value.headers, body: parsed.value as T });
  }

  function itemsOf<T>(
    r: R,
    body: unknown,
    pick: ((body: unknown) => readonly T[]) | undefined,
  ): Result<readonly T[], Failure> {
    try {
      const items: unknown = pick === undefined ? body : pick(body);
      if (Array.isArray(items)) return ok(items as readonly T[]);
    } catch {
      // falls through to the failure below
    }
    return err(domainError("unavailable", `${label} ${r.op} answered an unexpected list shape`));
  }

  return { fail, exchange, answer, itemsOf };
}
