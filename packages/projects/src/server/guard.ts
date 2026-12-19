import type { Async, ModelRef, ProjectId } from "@livespec/contracts";

/**
 * Decides whether a project may switch to another workflow pack; implemented by `@livespec/packs`.
 * Called OUTSIDE any store unit of work (it may query the outer store); the settings unit then
 * re-checks the version, so the decision is advisory against concurrent writers.
 */
export type WorkflowPackGuard = {
  check(
    projectId: ProjectId,
    packId: string,
  ): Async<void, "pack-switch-refused" | "pack-not-installed">;
};

/**
 * Decides whether a model is in the orchestrator pool; implemented by `@livespec/model-pools`.
 * Called OUTSIDE any store unit of work, like the pack guard.
 */
export type OrchestratorModelGuard = {
  check(ref: ModelRef): Async<void, "model-not-in-pool">;
};
