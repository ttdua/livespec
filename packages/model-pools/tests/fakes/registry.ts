import type { ModelRegistry, RegistryEntry } from "../../src/domain/values.ts";

/** Registry over a fixed entry list, looked up by `provider/id`. */
export class StaticModelRegistry implements ModelRegistry {
  private readonly entries = new Map<string, RegistryEntry>();

  constructor(entries: readonly RegistryEntry[]) {
    for (const entry of entries) this.entries.set(`${entry.provider}/${entry.id}`, entry);
  }

  lookup(providerSlashId: string): RegistryEntry | undefined {
    return this.entries.get(providerSlashId);
  }
}
