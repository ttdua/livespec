import type { Async, ProjectId } from "@livespec/contracts";

/** Decides whether a project may switch to another workflow pack; implemented by `@livespec/packs`. */
export type WorkflowPackGuard = {
  check(
    projectId: ProjectId,
    packId: string,
  ): Async<void, "pack-switch-refused" | "pack-not-installed">;
};
