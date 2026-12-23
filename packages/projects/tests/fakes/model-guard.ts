import { domainError, err, ok, type ModelRef } from "@livespec/contracts";
import type { OrchestratorModelGuard } from "../../src/server/guard.ts";

/** A guard that accepts every model. */
export function acceptingModelGuard(): OrchestratorModelGuard {
  return { check: async () => ok(undefined) };
}

/** A guard that accepts only `pi-ai` models whose id is in `ids`. */
export function poolModelGuard(ids: Iterable<string>): OrchestratorModelGuard {
  const pool = new Set(ids);
  return {
    check: async (ref: ModelRef) =>
      ref.agentId === "pi-ai" && pool.has(ref.modelId)
        ? ok(undefined)
        : err(
            domainError(
              "model-not-in-pool",
              `model ${ref.modelId} is not in the orchestrator pool`,
              {
                agentId: ref.agentId,
                modelId: ref.modelId,
              },
            ),
          ),
  };
}
