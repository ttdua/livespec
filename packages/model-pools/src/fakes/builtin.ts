import type { DiscoveredModel } from "../domain/orchestrator-providers.ts";
import type { BuiltinCatalog } from "../server/ports.ts";

type Entry = { id: string; name: string; models?: readonly DiscoveredModel[] };

/** A fixed built-in catalog. */
export function staticBuiltinCatalog(entries: readonly Entry[]): BuiltinCatalog {
  return {
    providers: () => entries.map(({ id, name }) => ({ id, name })),
    models: (providerId) => entries.find((e) => e.id === providerId)?.models ?? [],
  };
}
