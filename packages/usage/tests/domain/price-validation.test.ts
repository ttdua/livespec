import { describe, expect, test } from "bun:test";
import type { Result } from "@livespec/contracts";
import type { InvalidPrice } from "../../src/domain/issues.ts";
import { validateAlias, validateOverride } from "../../src/domain/price-validation.ts";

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

const paths = (r: Result<unknown, InvalidPrice>) => {
  expect(r.ok).toBe(false);
  if (r.ok) return [];
  return r.error.details.issues.map((i) => i.path);
};

describe("field issues", () => {
  test("every wrong rate is named", () => {
    const r = validateOverride({ modelId: "a/b", rates: { ...rates, input: -1, output: NaN } });
    expect(paths(r)).toEqual(["rates.input", "rates.output"]);
    expect(!r.ok && r.error.message).toStartWith("invalid price: rates.input: ");
  });
  test("a missing model id is named", () => {
    expect(paths(validateOverride({ rates }))).toEqual(["modelId"]);
  });
  test("non-object rates is named", () => {
    expect(paths(validateOverride({ modelId: "a/b", rates: 3 }))).toEqual(["rates"]);
  });
  test("a missing rate is named, the others still checked", () => {
    const r = validateOverride({ modelId: "", rates: { input: 1, output: -2 } });
    expect(paths(r)).toEqual(["modelId", "rates.output", "rates.cacheRead", "rates.cacheWrite"]);
  });
  test("a self alias is named at to", () => {
    expect(paths(validateAlias({ from: "a/x", to: "a/x" }))).toEqual(["to"]);
  });
  test("an empty from and to are both named", () => {
    expect(paths(validateAlias({ from: "", to: "" }))).toEqual(["from", "to"]);
  });
  test("refused codes stay invalid-price", () => {
    const r = validateAlias({ from: "", to: "" });
    expect(!r.ok && r.error.code).toBe("invalid-price");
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
