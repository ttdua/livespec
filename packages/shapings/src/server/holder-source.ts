import type { ProjectId } from "@livespec/contracts";
import type { ShapingRepository } from "./ports.ts";

export type ShapingHolder = Readonly<{ kind: "shaping"; id: string; title: string }>;

export type ShapingHolderSource = {
  holders(projectId: ProjectId): Promise<readonly ShapingHolder[]>;
};

/**
 * Queued and active Shapings hold their project's pack and block its delete. Reads through `repo`:
 * pass one bound to the unit when the answer guards a write.
 */
export function createShapingHolderSource(repo: ShapingRepository): ShapingHolderSource {
  return {
    async holders(projectId) {
      const shapings = await repo.byProject(projectId);
      return shapings
        .filter((s) => s.state.stage === "queued" || s.state.stage === "active")
        .map((s) => ({ kind: "shaping", id: s.id, title: s.title }));
    },
  };
}
