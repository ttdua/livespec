import {
  domainError,
  err,
  ok,
  type Async,
  type Clock,
  type DomainError,
  type ForgeErrorCode,
  type Logger,
} from "@livespec/contracts";
import * as v from "valibot";
import type { Connection } from "../domain/account.ts";
import type { KnownTokens } from "../domain/known-tokens.ts";
import { redactTokens } from "../domain/redact.ts";
import type { TokenSource } from "../services/token-source.ts";
import {
  isRateLimited,
  namesRateLimit,
  rateLimitWaitMs,
  SHORT_WAIT_MS,
  statusCode,
} from "./failures.ts";
import { parseJson } from "../parse-json.ts";
import { messageOf } from "./json.ts";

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
};

/**
 * Statuses a caller treats as an answer instead of a failure, with the schema of their body; a body
 * that is not JSON is read as `undefined`. A rate-limited answer is never expected.
 */
export type Expected<E> = {
  readonly statuses: readonly number[];
  readonly schema: v.GenericSchema<unknown, E>;
  /** A 403 whose message names a rate limit is then rate-limited, not an answer. */
  readonly limitInMessage?: boolean;
};

/**
 * A 2xx answer carries the body validated by the caller's schema; an `expected` status carries the
 * body validated by the expected schema. Without `expected`, `E` is `never` and `body` is `T`.
 */
export type RestAnswer<T, E = never> =
  | { readonly kind: "ok"; readonly status: number; readonly headers: Headers; readonly body: T }
  | {
      readonly kind: "expected";
      readonly status: number;
      readonly headers: Headers;
      readonly body: E;
    };

const isSuccess = (status: number): boolean => status >= 200 && status < 300;

/**
 * Retry policy: one token refresh on 401 and one short rate-limit wait. With `limitInMessage`, the
 * message of a 403 can name a rate limit too.
 */
export function decide(
  raw: Raw,
  expect: readonly number[],
  state: RetryState,
  now: Date,
  limitInMessage = false,
): Verdict {
  const limited =
    isRateLimited(raw.status, raw.headers) ||
    (limitInMessage && namesRateLimit(raw.status, messageOf(raw.text)));
  const expected = expect.includes(raw.status) && !limited;
  if (isSuccess(raw.status) || expected) return { kind: "done" };
  if (raw.status === 401) {
    return state.refreshed ? { kind: "fail", code: "unauthorized" } : { kind: "refresh" };
  }
  const code = limited ? "rate-limited" : statusCode(raw.status, raw.headers);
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
  readonly fail: (code: ForgeErrorCode, message: string) => Awaited<Async<never, ForgeErrorCode>>;
  /** A body that does not satisfy its schema is `unavailable`. */
  readonly answer: <T, E = never>(
    r: R,
    url: string,
    schema: v.GenericSchema<unknown, T>,
    expected?: Expected<E>,
  ) => Async<RestAnswer<T, E>, ForgeErrorCode>;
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
  async function exchange(
    r: R,
    url: string,
    expected: Expected<unknown> | undefined,
  ): Async<Raw, ForgeErrorCode> {
    const statuses = expected?.statuses ?? [];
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
      const now = deps.clock.now();
      const verdict = decide(raw, statuses, state, now, expected?.limitInMessage);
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

  async function answer<T, E = never>(
    r: R,
    url: string,
    schema: v.GenericSchema<unknown, T>,
    expected?: Expected<E>,
  ): Async<RestAnswer<T, E>, ForgeErrorCode> {
    const raw = await exchange(r, url, expected);
    if (!raw.ok) return raw;
    const { status, headers } = raw.value;
    const json = parseJson(raw.value.text);
    const isExpected = expected !== undefined && expected.statuses.includes(status);
    if (!json.ok && !isExpected) {
      return fail("unavailable", `${label} ${r.op} answered ${status} without JSON`);
    }
    const value = json.ok ? json.value : undefined;
    const unexpectedShape = () =>
      fail("unavailable", `${label} ${r.op} answered ${status} with an unexpected body shape`);
    if (isExpected) {
      const body = v.safeParse(expected.schema, value);
      return body.success
        ? ok({ kind: "expected", status, headers, body: body.output })
        : unexpectedShape();
    }
    const body = v.safeParse(schema, value);
    return body.success
      ? ok({ kind: "ok", status, headers, body: body.output })
      : unexpectedShape();
  }

  return { fail, answer };
}
