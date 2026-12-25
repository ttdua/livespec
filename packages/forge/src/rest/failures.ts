import type { ForgeErrorCode } from "@livespec/contracts";

/** Waits at or below this are slept; longer ones fail at once. */
export const SHORT_WAIT_MS = 10_000;
const DEFAULT_WAIT_MS = 60_000;

/** True for 429, and for 403 carrying an exhausted quota or a `retry-after`. */
export function isRateLimited(status: number, headers: Headers): boolean {
  if (status === 429) return true;
  if (status !== 403) return false;
  return headers.get("x-ratelimit-remaining") === "0" || headers.has("retry-after");
}

/** True for a 403 whose message names a rate limit, whatever its headers say. */
export function namesRateLimit(status: number, message: string): boolean {
  return status === 403 && /rate limit/i.test(message);
}

function seconds(value: string | null): number | undefined {
  if (value === null || !/^\d+$/.test(value)) return undefined;
  return Number(value);
}

/** Milliseconds to wait: `retry-after`, else the reset time minus now, else 60 s. Never negative. */
export function rateLimitWaitMs(headers: Headers, now: Date): number {
  const retryAfter = seconds(headers.get("retry-after"));
  if (retryAfter !== undefined) return Math.max(0, retryAfter * 1000);
  const reset = seconds(headers.get("x-ratelimit-reset"));
  if (reset !== undefined) return Math.max(0, reset * 1000 - now.getTime());
  return DEFAULT_WAIT_MS;
}

/** Failure code of a non-2xx answer (D5). Rate-limited answers are decided by the caller. */
export function statusCode(status: number, headers: Headers): ForgeErrorCode {
  if (isRateLimited(status, headers)) return "rate-limited";
  if (status === 401 || status === 403) return "unauthorized";
  if (status === 404 || status === 410) return "not-found";
  if (status === 405 || status === 409) return "conflict";
  if (status === 422) return "invalid";
  if (status >= 500) return "unavailable";
  return "invalid";
}
