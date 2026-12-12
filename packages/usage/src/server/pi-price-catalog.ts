import { getBuiltinModels, getBuiltinProviders } from "@earendil-works/pi-ai/providers/all";
import type { ModelRates, PriceCatalog } from "../domain/prices.ts";

type Registry = {
  readonly exact: ReadonlyMap<string, ModelRates>;
  readonly bare: ReadonlyMap<string, readonly ModelRates[]>;
};

const sameRates = (a: ModelRates, b: ModelRates) => JSON.stringify(a) === JSON.stringify(b);

function build(): Registry {
  const exact = new Map<string, ModelRates>();
  const bare = new Map<string, ModelRates[]>();
  for (const provider of getBuiltinProviders()) {
    for (const model of getBuiltinModels(provider)) {
      const { input, output, cacheRead, cacheWrite, tiers } = model.cost;
      const rates: ModelRates = {
        input,
        output,
        cacheRead,
        cacheWrite,
        ...(tiers === undefined
          ? {}
          : {
              tiers: tiers.map((t) => ({
                inputTokensAbove: t.inputTokensAbove,
                input: t.input,
                output: t.output,
                cacheRead: t.cacheRead,
                cacheWrite: t.cacheWrite,
              })),
            }),
      };
      exact.set(`${model.provider}/${model.id}`, rates);
      bare.set(model.id, [...(bare.get(model.id) ?? []), rates]);
    }
  }
  return { exact, bare };
}

/** Catalog over pi's built-in models; built on first lookup. */
export function piPriceCatalog(): PriceCatalog {
  let registry: Registry | undefined;
  return {
    rates(provider, modelId) {
      registry ??= build();
      if (provider !== undefined) return registry.exact.get(`${provider}/${modelId}`);
      const all = registry.bare.get(modelId);
      const first = all?.[0];
      if (first === undefined) return undefined;
      return all?.every((r) => sameRates(r, first)) === true ? first : undefined;
    },
  };
}
