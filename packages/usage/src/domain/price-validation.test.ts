import { describe, expect, test } from "bun:test";
import { validateAlias, validateOverride } from "./price-validation.ts";

const rates = { input: 1, output: 2, cacheRead: 0.5, cacheWrite: 0 };

describe("validateOverride", () => {
  test("accepts a valid override", () => {
    expect(validateOverride({ modelId: "a/b", rates })).toEqual({
      ok: true,
      value: { modelId: "a/b", rates },
    });
  });
  test.each([
    ["negative rate", { modelId: "a/b", rates: { ...rates, input: -1 } }],
    ["NaN rate", { modelId: "a/b", rates: { ...rates, output: NaN } }],
    ["infinite rate", { modelId: "a/b", rates: { ...rates, cacheRead: Infinity } }],
    ["missing field", { modelId: "a/b", rates: { input: 1, output: 1, cacheRead: 1 } }],
    ["empty model id", { modelId: "", rates }],
    ["not an object", null],
  ])("refuses %s", (_name, raw) => {
    const r = validateOverride(raw);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("invalid-price");
  });
});

describe("validateAlias", () => {
  test("accepts a valid alias", () => {
    expect(validateAlias({ from: "a/x", to: "b/y" })).toEqual({
      ok: true,
      value: { from: "a/x", to: "b/y" },
    });
  });
  test.each([
    ["self alias", { from: "a/x", to: "a/x" }],
    ["missing to", { from: "a/x" }],
    ["empty from", { from: "", to: "b" }],
  ])("refuses %s", (_name, raw) => {
    const r = validateAlias(raw);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("invalid-price");
  });
});

describe("id trimming", () => {
  test("override model id is trimmed", () => {
    const r = validateOverride({ modelId: " a/b ", rates });
    expect(r.ok && r.value.modelId).toBe("a/b");
  });
  test("alias ids are trimmed", () => {
    const r = validateAlias({ from: " a/x", to: "b/y " });
    expect(r.ok && r.value).toEqual({ from: "a/x", to: "b/y" });
  });
  test("an alias onto itself after trimming is refused", () => {
    expect(validateAlias({ from: "a/x", to: " a/x" }).ok).toBe(false);
  });
});
