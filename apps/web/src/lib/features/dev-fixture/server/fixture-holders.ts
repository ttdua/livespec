import type { ProjectId } from "@livespec/contracts";
import type { HolderSource } from "@livespec/packs";
import type { Holder } from "@livespec/projects";

/** Fixture work that holds a project's workflow pack; bound as a dev `HolderSource`. */
export interface FixtureHolders {
  readonly source: HolderSource;
  set(projectId: ProjectId, holders: readonly Holder[]): void;
  clear(): void;
}

export function createFixtureHolders(): FixtureHolders {
  const byProject = new Map<ProjectId, readonly Holder[]>();
  return {
    source: { holders: async (projectId) => byProject.get(projectId) ?? [] },
    set: (projectId, holders) => void byProject.set(projectId, holders),
    clear: () => byProject.clear(),
  };
}
