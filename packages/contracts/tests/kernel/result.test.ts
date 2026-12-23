import { describe, expect, test } from "bun:test";
import { domainError } from "../../src/kernel/errors.ts";
import { err, ok } from "../../src/kernel/result.ts";

describe("Result", () => {
  test("ok carries a value", () => {
    expect(ok(5)).toEqual({ ok: true, value: 5 });
  });

  test("err carries a domain error without details", () => {
    const r = err(domainError("not-found", "missing"));
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error("expected err");
    expect(r.error.code).toBe("not-found");
    expect(r.error.message).toBe("missing");
    expect("details" in r.error).toBe(false);
  });

  test("domainError keeps details when given", () => {
    expect(domainError("conflict", "x", { paths: ["a"] }).details).toEqual({ paths: ["a"] });
  });
});
