import { describe, expect, test } from "bun:test";
import { isRateLimited, rateLimitWaitMs, statusCode } from "../../src/rest/failures.ts";

const h = (init: Record<string, string> = {}) => new Headers(init);
const NOW = new Date("2026-10-21T07:00:00Z");

describe("statusCode", () => {
  test.each([
    [401, "unauthorized"],
    [403, "unauthorized"],
    [404, "not-found"],
    [410, "not-found"],
    [405, "conflict"],
    [409, "conflict"],
    [422, "invalid"],
    [418, "invalid"],
    [500, "unavailable"],
    [502, "unavailable"],
  ] as const)("%d → %s", (status, code) => {
    expect(statusCode(status, h({ "x-ratelimit-remaining": "5" }))).toBe(code);
  });

  test("a rate-limited answer → rate-limited", () => {
    expect(statusCode(429, h())).toBe("rate-limited");
  });
});

describe("isRateLimited", () => {
  test("429", () => expect(isRateLimited(429, h())).toBe(true));
  test("403 with an exhausted quota", () =>
    expect(isRateLimited(403, h({ "x-ratelimit-remaining": "0" }))).toBe(true));
  test("403 with retry-after", () =>
    expect(isRateLimited(403, h({ "retry-after": "1" }))).toBe(true));
  test("plain 403", () =>
    expect(isRateLimited(403, h({ "x-ratelimit-remaining": "5" }))).toBe(false));
  test("404", () => expect(isRateLimited(404, h({ "retry-after": "1" }))).toBe(false));
});

describe("rateLimitWaitMs", () => {
  const reset = (offsetSeconds: number) => String(Math.floor(NOW.getTime() / 1000) + offsetSeconds);

  test("retry-after seconds", () =>
    expect(rateLimitWaitMs(h({ "retry-after": "3" }), NOW)).toBe(3000));
  test("reset in the future", () =>
    expect(rateLimitWaitMs(h({ "x-ratelimit-reset": reset(900) }), NOW)).toBe(900_000));
  test("no headers → 60 s", () => expect(rateLimitWaitMs(h(), NOW)).toBe(60_000));
  test("reset in the past → 0", () =>
    expect(rateLimitWaitMs(h({ "x-ratelimit-reset": reset(-5) }), NOW)).toBe(0));
  test("a date-valued retry-after falls back to the reset", () =>
    expect(
      rateLimitWaitMs(
        h({ "retry-after": "Wed, 21 Oct 2026 07:28:00 GMT", "x-ratelimit-reset": reset(7) }),
        NOW,
      ),
    ).toBe(7000));
  test("a date-valued retry-after without a reset → 60 s", () =>
    expect(rateLimitWaitMs(h({ "retry-after": "Wed, 21 Oct 2026 07:28:00 GMT" }), NOW)).toBe(
      60_000,
    ));
  test.each(["0x10", "1e3"])("a non-decimal retry-after %s is unparsable → 60 s", (v) =>
    expect(rateLimitWaitMs(h({ "retry-after": v }), NOW)).toBe(60_000),
  );
  test("a non-decimal reset is unparsable → 60 s", () =>
    expect(rateLimitWaitMs(h({ "x-ratelimit-reset": "0x10" }), NOW)).toBe(60_000));
});
