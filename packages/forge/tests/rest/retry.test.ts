import { describe, expect, test } from "bun:test";
import { decide, type Raw, type RetryState } from "../../src/rest/retry.ts";

const NOW = new Date("2026-10-21T07:00:00Z");
const fresh: RetryState = { refreshed: false, waited: false };
const raw = (status: number, headers: Record<string, string> = {}): Raw => ({
  status,
  headers: new Headers(headers),
  text: "",
});

describe("decide", () => {
  test("a rate-limited 403 is not an expected answer", () => {
    const limited = raw(403, { "retry-after": "900" });
    expect(decide(limited, [403], fresh, NOW)).toMatchObject({
      kind: "fail",
      code: "rate-limited",
    });
    expect(decide(raw(403), [403], fresh, NOW)).toEqual({ kind: "done" });
  });

  test("success and expected statuses are done", () => {
    expect(decide(raw(200), [], fresh, NOW)).toEqual({ kind: "done" });
    expect(decide(raw(404), [404], fresh, NOW)).toEqual({ kind: "done" });
  });

  test("401 refreshes once, then fails unauthorized", () => {
    expect(decide(raw(401), [], fresh, NOW)).toEqual({ kind: "refresh" });
    expect(decide(raw(401), [], { ...fresh, refreshed: true }, NOW)).toEqual({
      kind: "fail",
      code: "unauthorized",
    });
  });

  test("a short rate limit waits once", () => {
    const limited = raw(429, { "retry-after": "3" });
    expect(decide(limited, [], fresh, NOW)).toEqual({ kind: "wait", ms: 3000 });
    const again = decide(limited, [], { ...fresh, waited: true }, NOW);
    expect(again).toEqual({
      kind: "fail",
      code: "rate-limited",
      hint: "retry after 2026-10-21T07:00:03.000Z",
    });
  });

  test("a long rate limit fails with a hint", () => {
    const v = decide(raw(429, { "retry-after": "60" }), [], fresh, NOW);
    expect(v).toEqual({
      kind: "fail",
      code: "rate-limited",
      hint: "retry after 2026-10-21T07:01:00.000Z",
    });
  });

  test("other statuses fail with their code", () => {
    expect(decide(raw(409), [], fresh, NOW)).toEqual({ kind: "fail", code: "conflict" });
  });
});
