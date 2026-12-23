import { domainError, err, ok, type ProjectId } from "@livespec/contracts";
import type { Holder, WorkflowPackGuard } from "@livespec/projects";
import type { HolderSource, PackRepository } from "./ports.ts";

export type WorkflowPackGuardDeps = {
  readonly repo: PackRepository;
  readonly sources: readonly HolderSource[];
};

const describeHolder = (h: Holder): string =>
  `${h.kind} ${h.id}${h.title === undefined ? "" : ` (${h.title})`}`;

/**
 * Refuses a pack switch while work holds the project's pack or the target pack is not installed.
 * It is called inside the unit that stores the settings, so `repo` and `sources` must read only
 * through that unit's transaction.
 */
export function createWorkflowPackGuard({
  repo,
  sources,
}: WorkflowPackGuardDeps): WorkflowPackGuard {
  return {
    async check(projectId: ProjectId, packId: string) {
      const holders = (await Promise.all(sources.map((s) => s.holders(projectId)))).flat();
      if (holders.length > 0) {
        return err(
          domainError(
            "pack-switch-refused",
            `workflow pack is held by ${holders.map(describeHolder).join(", ")}`,
            { holders },
          ),
        );
      }
      if ((await repo.findPack(packId)) === undefined) {
        return err(
          domainError("pack-not-installed", `pack ${packId} is not installed`, { packId }),
        );
      }
      return ok(undefined);
    },
  };
}
