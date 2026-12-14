import type { SecretOrigin } from "../ports.ts";
import type { McpLibraryDeps } from "./deps.ts";

export type ResolvedVariable = { value: string; origin: SecretOrigin };

/** Resolves each distinct name once; unresolved names are absent from the map. */
export async function resolveVariables(
  deps: McpLibraryDeps,
  names: readonly string[],
): Promise<ReadonlyMap<string, ResolvedVariable>> {
  const found = new Map<string, ResolvedVariable>();
  for (const name of new Set(names)) {
    const secret = await deps.secrets.get(name);
    if (secret !== undefined && secret.value !== "") found.set(name, secret);
  }
  return found;
}

/** The plain values, as the domain's plan and placeholder functions expect them. */
export const valuesOf = (
  found: ReadonlyMap<string, ResolvedVariable>,
): ReadonlyMap<string, string> => new Map([...found].map(([name, r]) => [name, r.value]));
