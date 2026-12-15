import type { ModelRegistry } from "@livespec/model-pools";
import { StaticModelRegistry } from "@livespec/model-pools/fakes";

export interface ModelsFixture {
  /** Knows exactly the ids added since the last reset. */
  readonly registry: ModelRegistry;
  /** `provider/id`, as the orchestrator pool looks it up. */
  add(providerSlashId: string): void;
  reset(): void;
}

/** A registry entry for a `provider/id` string; the id keeps every later `/`. */
function entryOf(providerSlashId: string): { provider: string; id: string } {
  const slash = providerSlashId.indexOf("/");
  return slash < 0
    ? { provider: "fixture", id: providerSlashId }
    : { provider: providerSlashId.slice(0, slash), id: providerSlashId.slice(slash + 1) };
}

export function createModelsFixture(): ModelsFixture {
  let inner = new StaticModelRegistry([]);
  const known = new Map<string, { provider: string; id: string }>();
  return {
    registry: { lookup: (providerSlashId) => inner.lookup(providerSlashId) },
    add(providerSlashId) {
      const entry = entryOf(providerSlashId);
      known.set(`${entry.provider}/${entry.id}`, entry);
      inner = new StaticModelRegistry([...known.values()]);
    },
    reset() {
      known.clear();
      inner = new StaticModelRegistry([]);
    },
  };
}
