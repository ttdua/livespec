import { isRecord } from "@livespec/contracts";
import { getBuiltinModels, getBuiltinProviders } from "@earendil-works/pi-ai/providers/all";
import type { ModelCost, ModelRegistry, RegistryEntry } from "../domain/values.ts";

/** Registry over pi-ai's static built-in catalog (no network, no credentials). */
export function piModelRegistry(): ModelRegistry {
  let entries: Map<string, RegistryEntry> | undefined;
  return {
    lookup(providerSlashId) {
      entries ??= buildEntries();
      return entries.get(providerSlashId);
    },
  };
}

function buildEntries(): Map<string, RegistryEntry> {
  const entries = new Map<string, RegistryEntry>();
  for (const provider of getBuiltinProviders()) {
    for (const model of getBuiltinModels(provider)) {
      const flag: unknown = isRecord(model.compat)
        ? model.compat["supportsMidConvoEffort"]
        : undefined;
      const supportsMidConvoEffort = typeof flag === "boolean" ? flag : undefined;
      entries.set(`${model.provider}/${model.id}`, {
        provider: model.provider,
        id: model.id,
        cost: copyCost(model.cost),
        ...(supportsMidConvoEffort === undefined ? {} : { supportsMidConvoEffort }),
      });
    }
  }
  return entries;
}

function copyCost(cost: ModelCost): ModelCost {
  const { input, output, cacheRead, cacheWrite } = cost;
  return {
    ...(input === undefined ? {} : { input }),
    ...(output === undefined ? {} : { output }),
    ...(cacheRead === undefined ? {} : { cacheRead }),
    ...(cacheWrite === undefined ? {} : { cacheWrite }),
  };
}
