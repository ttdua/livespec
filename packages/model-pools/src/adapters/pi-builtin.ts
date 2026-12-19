import { getBuiltinModels, getBuiltinProviders } from "@earendil-works/pi-ai/providers/all";
import type { DiscoveredModel } from "../domain/orchestrator-providers.ts";
import type { BuiltinCatalog } from "../server/ports.ts";

/** Built-in catalog over pi-ai's static data (no network, no credentials). */
export function piBuiltinCatalog(): BuiltinCatalog {
  return {
    // pi-ai exposes no display name for a provider, so the id doubles as the name.
    providers: () => getBuiltinProviders().map((id) => ({ id, name: id })),
    models(providerId): readonly DiscoveredModel[] {
      const provider = getBuiltinProviders().find((id) => id === providerId);
      if (provider === undefined) return [];
      return getBuiltinModels(provider).map((m) => ({
        id: m.id,
        name: m.name,
        contextWindow: m.contextWindow,
      }));
    },
  };
}
