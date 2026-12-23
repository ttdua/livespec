import type { ProjectId } from "@livespec/contracts";
import type { ChangeRepository } from "./ports.ts";

export type ChangeHolder = Readonly<{ kind: "change"; id: string; title: string }>;

export type ChangeHolderSource = {
  holders(projectId: ProjectId): Promise<readonly ChangeHolder[]>;
};

/**
 * Started, open changes hold their project's pack and block its delete. Reads through `repo`:
 * pass one bound to the unit when the answer guards a write.
 */
export function createChangeHolderSource(repo: ChangeRepository): ChangeHolderSource {
  return {
    async holders(projectId) {
      const changes = await repo.byProject(projectId);
      return changes
        .filter((c) => c.state.stage === "started")
        .map((c) => ({ kind: "change", id: c.id, title: c.name }));
    },
  };
}
