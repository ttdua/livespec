import { describe, expect, test } from "bun:test";
import { createToken, tokenMatches } from "../../../apps/web/src/lib/server/daemon/token";

describe("token", () => {
  test("createToken is 43 url-safe chars and unique", () => {
    const a = createToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(createToken()).not.toBe(a);
  });
  test("tokenMatches", () => {
    const t = createToken();
    expect(tokenMatches(t, t)).toBe(true);
    expect(tokenMatches(t, createToken())).toBe(false);
    expect(tokenMatches(t, t.slice(1))).toBe(false);
    expect(tokenMatches(t, null)).toBe(false);
    expect(tokenMatches(t, undefined)).toBe(false);
    expect(tokenMatches(t, "")).toBe(false);
    expect(tokenMatches(t, "é".repeat(43))).toBe(false);
  });
});
