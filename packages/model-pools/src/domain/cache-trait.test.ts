import { describe, expect, test } from "bun:test";
import { seedTrait } from "./cache-trait.ts";
import type { RegistryEntry } from "./values.ts";

const entry = (provider: string, extra: Partial<RegistryEntry> = {}): RegistryEntry => ({
  provider,
  id: "model-1",
  ...extra,
});

describe("seedTrait", () => {
  test("supportsMidConvoEffort true gives false", () => {
    expect(seedTrait(entry("anthropic", { supportsMidConvoEffort: true }))).toEqual({
      breaksCache: false,
      breaksCacheSource: "seed",
    });
  });

  test("known-losing provider without the flag gives true", () => {
    expect(seedTrait(entry("anthropic"))).toEqual({
      breaksCache: true,
      breaksCacheSource: "seed",
    });
  });

  test("other provider without the flag stays unset", () => {
    expect(seedTrait(entry("openrouter"))).toEqual({});
  });

  test("unknown model stays unset", () => {
    expect(seedTrait(undefined)).toEqual({});
  });
});
