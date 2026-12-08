import type { ModelCost, RegistryEntry } from "./values.ts";

export const KNOWN_LOSING_PROVIDERS: readonly string[] = [
  "anthropic",
  "openai",
  "openai-codex",
  "google",
  "google-vertex",
  "github-copilot",
];

export type SeededTrait = { breaksCache?: boolean; breaksCacheSource?: "seed" };

/** Seeds `effort-change-breaks-cache` from pi's registry entry; unset when unknown. */
export function seedTrait(entry: RegistryEntry | undefined): SeededTrait {
  if (entry === undefined) return {};
  if (entry.supportsMidConvoEffort === true) {
    return { breaksCache: false, breaksCacheSource: "seed" };
  }
  if (KNOWN_LOSING_PROVIDERS.includes(entry.provider)) {
    return { breaksCache: true, breaksCacheSource: "seed" };
  }
  return {};
}

/** Cost seeded from the registry entry; empty when unknown. */
export function seedCost(entry: RegistryEntry | undefined): ModelCost {
  return entry?.cost === undefined ? {} : { ...entry.cost };
}
