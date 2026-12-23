import type { ChangeRow, ChangesService } from "@livespec/changes";
import type { ProjectId } from "@livespec/contracts";
import type { ChangeIssuesRead } from "@livespec/orchestrator";
import type { PacksService } from "@livespec/packs";
import type { ShapingsService } from "@livespec/shapings";
import { changeGroups } from "../domain/change-groups.ts";
import { phaseOrder, pinnedVersionIds, type PinnedFlow } from "../domain/phase-order.ts";
import { shapingGroups } from "../domain/shaping-groups.ts";
import type { Board } from "../domain/types.ts";
import type { BoardStamps } from "./board-stamps.ts";

export type BoardService = {
  read(projectId: ProjectId): Promise<Board>;
  version(projectId: ProjectId): Promise<string>;
};

export type BoardServiceDeps = {
  changes: Pick<ChangesService, "listChanges">;
  shapings: Pick<ShapingsService, "listShapings">;
  changeIssues: ChangeIssuesRead;
  packs: Pick<PacksService, "flows">;
  stamps: Pick<BoardStamps, "stamp">;
};

/** The board of a project from a fixed number of reads, whatever the row count. */
export function createBoardService({
  changes,
  shapings,
  changeIssues,
  packs,
  stamps,
}: BoardServiceDeps): BoardService {
  const version = async (projectId: ProjectId): Promise<string> => stamps.stamp(projectId);
  // The packs read waits for the rows: it is given only the versions they pin.
  async function readChangesWithFlows(projectId: ProjectId): Promise<{
    rows: readonly ChangeRow[];
    flows: readonly PinnedFlow[];
  }> {
    const listed = await changes.listChanges(projectId);
    return { rows: listed, flows: await packs.flows(pinnedVersionIds(listed)) };
  }
  return {
    version,
    async read(projectId) {
      // The stamp first: an event during the reads only makes the board look stale, so it is re-read.
      const stamp = await version(projectId);
      const [{ rows, flows }, issues, shapingRows] = await Promise.all([
        readChangesWithFlows(projectId),
        changeIssues(projectId),
        shapings.listShapings(projectId),
      ]);
      return {
        version: stamp,
        changes: changeGroups(rows, issues, phaseOrder(rows, flows)),
        shapings: shapingGroups(shapingRows),
      };
    },
  };
}
