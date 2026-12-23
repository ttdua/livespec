import { describe, expect, test } from "bun:test";
import { seedTrait } from "../../src/domain/cache-trait.ts";
import { piModelRegistry } from "../../src/adapters/pi-registry.ts";

describe("piModelRegistry", () => {
  const registry = piModelRegistry();

  test("seeds against pi's real catalog", () => {
    expect(seedTrait(registry.lookup("anthropic/claude-opus-5")).breaksCache).toBe(false);
    expect(seedTrait(registry.lookup("google/gemini-4-neon")).breaksCache).toBe(true);
  });

  test("unknown model is undefined", () => {
    expect(registry.lookup("acme/none")).toBeUndefined();
  });

  test("splits on the first slash of a real slash id", () => {
    const entry = registry.lookup("vercel-ai-gateway/alibaba/qwen-3-14b");
    expect(entry?.provider).toBe("vercel-ai-gateway");
    expect(entry?.id).toBe("alibaba/qwen-3-14b");
  });

  test("copies cost without tiers", () => {
    const cost = registry.lookup("anthropic/claude-opus-5")?.cost;
    expect(cost).toEqual({ input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 });
  });
});
