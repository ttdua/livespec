import { describe, expect, test } from "bun:test";
import { formatReference, parseReference, type Reference } from "./reference.ts";

describe("formatReference", () => {
  test("encodes the id", () => {
    const ref: Reference = { kind: "requirement", id: "rate-limit/per-ip-cap", version: 3 };
    expect(formatReference(ref)).toBe("ref:requirement/rate-limit%2Fper-ip-cap@3");
  });
  test("encodes parentheses and at signs", () => {
    expect(formatReference({ kind: "change", id: "a)b@c", version: 1 })).toBe(
      "ref:change/a%29b%40c@1",
    );
  });
  test("a lone surrogate is a defect", () => {
    expect(() => formatReference({ kind: "change", id: "\uD800", version: 1 })).toThrow(
      "invalid reference id",
    );
  });
});

describe("parseReference", () => {
  test("decodes case-insensitive escapes", () => {
    const r = parseReference("ref:change/a%2fb@1");
    expect(r).toEqual({ ok: true, value: { kind: "change", id: "a/b", version: 1 } });
  });
  test.each(["a/b", "100%", "x@y", "p)q", "équipe", "a b".replace(" ", "_"), "(*)'!"])(
    "round trips %s",
    (id) => {
      const ref: Reference = { kind: "unit", id, version: 7 };
      expect(parseReference(formatReference(ref))).toEqual({ ok: true, value: ref });
    },
  );
  test.each([
    "ref:widget/x@1",
    "ref:change/x@0",
    "ref:change/x",
    "ref:change/@2",
    "ref:change/%E0%A4%A@1",
    "ref:change/a%20b@1",
    `ref:change/${"x".repeat(201)}@1`,
    "ref:change/x@9007199254740993",
    "ref:req/x@1",
  ])("refuses %s", (text) => {
    const r = parseReference(text);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("invalid-reference");
  });
});
