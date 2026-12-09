import type { McpLibraryDeps } from "./deps.ts";

/** Resolves each distinct name once; unresolved names are absent from the map. */
export async function resolveVariables(
  deps: McpLibraryDeps,
  names: readonly string[],
): Promise<ReadonlyMap<string, string>> {
  const values = new Map<string, string>();
  for (const name of new Set(names)) {
    const value = await deps.secrets.get(name);
    if (value !== undefined && value !== "") values.set(name, value);
  }
  return values;
}
