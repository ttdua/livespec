import { describe, expect, test } from "bun:test";
import { seedCost, seedTrait } from "../../src/domain/cache-trait.ts";
import type { RegistryEntry } from "../../src/domain/values.ts";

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

  test("explicit false on a known-losing provider seeds true", () => {
    expect(seedTrait(entry("anthropic", { supportsMidConvoEffort: false }))).toEqual({
      breaksCache: true,
      breaksCacheSource: "seed",
    });
  });

  test("unknown model stays unset", () => {
    expect(seedTrait(undefined)).toEqual({});
  });
});

describe("seedCost", () => {
  test("returns a copy, not the registry cost object", () => {
    const registryCost = { input: 3, output: 15 };
    const cost = seedCost(entry("openai", { cost: registryCost }));
    expect(cost).toEqual({ input: 3, output: 15 });
    expect(cost).not.toBe(registryCost);
  });
});
