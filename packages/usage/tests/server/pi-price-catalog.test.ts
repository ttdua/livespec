import { expect, test } from "bun:test";
import { piPriceCatalog } from "../../src/server/pi-price-catalog.ts";

const catalog = piPriceCatalog();

test("provider/id is looked up exactly", () => {
  expect(catalog.rates("anthropic", "claude-opus-5-5")).toMatchObject({
    input: 4,
    output: 20,
    cacheRead: 0.2,
    cacheWrite: 5,
  });
});

test("tiers are carried over", () => {
  const rates = catalog.rates("amazon-bedrock", "anthropic.claude-haiku-5-5");
  expect(rates?.tiers?.some((t) => t.inputTokensAbove >= 100_000)).toBe(true);
});

test("an unknown model is absent", () => {
  expect(catalog.rates("anthropic", "no-such-model")).toBeUndefined();
});

test("a bare id listed at different rates is ambiguous", () => {
  expect(catalog.rates("openai", "gpt-4o")?.input).toBe(2.5);
  expect(catalog.rates("cloudflare-ai-gateway", "gpt-4o")?.input).toBe(1.25);
  expect(catalog.rates(undefined, "gpt-4o")).toBeUndefined();
});

test("a bare id with the same rates everywhere returns them", () => {
  expect(catalog.rates(undefined, "claude-fable-5")).toEqual(
    catalog.rates("anthropic", "claude-fable-5"),
  );
  expect(catalog.rates(undefined, "claude-fable-5")).toBeDefined();
});

test("a model with all-zero rates is returned as zeros", () => {
  expect(catalog.rates("google", "gemma-4-31b-it")).toMatchObject({
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
  });
});
