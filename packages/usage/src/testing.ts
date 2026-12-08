import { idOf, type UsageRecord } from "@livespec/contracts";
import type { ModelRates, PriceCatalog } from "./domain/prices.ts";

export type StaticPriceEntry = {
  readonly provider: string;
  readonly modelId: string;
  readonly rates: ModelRates;
};

const sameRates = (a: ModelRates, b: ModelRates) =>
  a.input === b.input &&
  a.output === b.output &&
  a.cacheRead === b.cacheRead &&
  a.cacheWrite === b.cacheWrite &&
  JSON.stringify(a.tiers ?? []) === JSON.stringify(b.tiers ?? []);

/** In-memory catalog; a bare id matches only when all entries with it agree. */
export class StaticPriceCatalog implements PriceCatalog {
  constructor(private readonly entries: readonly StaticPriceEntry[]) {}

  rates(provider: string | undefined, modelId: string): ModelRates | undefined {
    const found = this.entries.filter(
      (e) => e.modelId === modelId && (provider === undefined || e.provider === provider),
    );
    const first = found[0];
    if (first === undefined) return undefined;
    return found.every((e) => sameRates(e.rates, first.rates)) ? first.rates : undefined;
  }
}

export function usageRecord(overrides: Partial<UsageRecord> = {}): UsageRecord {
  return {
    id: idOf("usage-record", "usage-1"),
    at: new Date("2026-12-01T00:00:00.000Z"),
    projectId: idOf("project", "proj-a"),
    role: "implementer",
    modelId: "anthropic/claude-x",
    tokens: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 },
    durationMs: 100,
    ...overrides,
  };
}
