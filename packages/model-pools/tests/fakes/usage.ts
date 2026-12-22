import type { OrchestratorModelUsage } from "../../src/server/ports.ts";

/** Answers `projectsUsing` from a fixed map of model id to projects. */
export function staticModelUsage(
  map: Readonly<Record<string, readonly { id: string; name: string }[]>> = {},
): OrchestratorModelUsage {
  return { projectsUsing: async (modelId) => map[modelId] ?? [] };
}
