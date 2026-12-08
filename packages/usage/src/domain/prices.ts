import { parseModelId } from "./model-id.ts";

/** USD per million tokens. */
export type ModelRateTier = {
  readonly inputTokensAbove: number;
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
};

export type ModelRates = {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly tiers?: readonly ModelRateTier[];
};

/** Bare id: `provider` undefined. Returns `undefined` when absent or ambiguous. */
export interface PriceCatalog {
  rates(provider: string | undefined, modelId: string): ModelRates | undefined;
}

export type PriceOverride = {
  readonly modelId: string;
  readonly rates: Omit<ModelRates, "tiers">;
};

export type ModelAlias = { readonly from: string; readonly to: string };

export type PriceBook = {
  readonly overrides: ReadonlyMap<string, Omit<ModelRates, "tiers">>;
  readonly aliases: ReadonlyMap<string, string>;
};

export type ResolvedPrice =
  | { kind: "priced"; rates: ModelRates; source: "registry" | "override" }
  | { kind: "unpriced" };

const allZero = (r: Omit<ModelRates, "tiers">) =>
  r.input === 0 && r.output === 0 && r.cacheRead === 0 && r.cacheWrite === 0;

/** Alias once, then the override of the resolved id, then the registry (all-zero registry = unpriced). */
export function resolvePrice(
  modelId: string,
  book: PriceBook,
  catalog: PriceCatalog,
): ResolvedPrice {
  const id = book.aliases.get(modelId) ?? modelId;
  const override = book.overrides.get(id);
  if (override !== undefined) return { kind: "priced", rates: override, source: "override" };
  const { provider, model } = parseModelId(id);
  const rates = catalog.rates(provider, model);
  if (rates === undefined || allZero(rates)) return { kind: "unpriced" };
  return { kind: "priced", rates, source: "registry" };
}
