import type { Async, ProjectId } from "@livespec/contracts";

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
