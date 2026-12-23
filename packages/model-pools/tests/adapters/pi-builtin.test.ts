import { describe, expect, test } from "bun:test";
import { piBuiltinCatalog } from "../../src/adapters/pi-builtin.ts";

describe("piBuiltinCatalog", () => {
  const catalog = piBuiltinCatalog();

  test("lists pi-ai providers", () => {
    expect(catalog.providers().map((p) => p.id)).toContain("anthropic");
  });

  test("lists the models of a provider", () => {
    expect(catalog.models("anthropic").map((m) => m.id)).toContain("claude-opus-5");
  });

  test("an unknown provider has no models", () => {
    expect(catalog.models("acme")).toEqual([]);
  });
});
