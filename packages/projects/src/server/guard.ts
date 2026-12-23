import type { Async, ModelRef, ProjectId } from "@livespec/contracts";

/**
 * Decides whether a project may switch to another workflow pack; implemented by `@livespec/packs`.
 * Called inside the unit of work that stores the settings: it must read only through that unit's
 * transaction.
 */
export type WorkflowPackGuard = {
  check(
    projectId: ProjectId,
    packId: string,
  ): Async<void, "pack-switch-refused" | "pack-not-installed">;
};

/**
 * Decides whether a model is in the orchestrator pool; implemented by `@livespec/model-pools`.
 * Called OUTSIDE any store unit of work.
 */
export type OrchestratorModelGuard = {
  check(ref: ModelRef): Async<void, "model-not-in-pool">;
};
