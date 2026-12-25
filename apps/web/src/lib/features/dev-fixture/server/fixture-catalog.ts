import { ok } from "@livespec/contracts";
import type { DiscoveredModel } from "@livespec/model-pools";
import type { ProviderModelCatalog } from "@livespec/model-pools/server";

export interface FixtureCatalog {
  /** Offers the same models for every custom provider, without any request. */
  readonly catalog: ProviderModelCatalog;
  set(models: readonly DiscoveredModel[]): void;
  reset(): void;
}

export function createFixtureCatalog(): FixtureCatalog {
  let offered: readonly DiscoveredModel[] = [];
  return {
    catalog: { list: async () => ok(offered) },
    set: (models) => {
      offered = models;
    },
    reset: () => {
      offered = [];
    },
  };
}
