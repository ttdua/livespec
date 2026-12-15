import type { ChangesService } from "@livespec/changes";
import type { ProjectId } from "@livespec/contracts";
import type { ShapingsService } from "@livespec/shapings";
import { changeGroups } from "../domain/change-groups.ts";
import { shapingGroups } from "../domain/shaping-groups.ts";
import type { Board } from "../domain/types.ts";
import type { BoardStamps } from "./board-stamps.ts";

export type BoardService = {
  read(projectId: ProjectId): Promise<Board>;
  version(projectId: ProjectId): Promise<string>;
};

export type BoardServiceDeps = {
  changes: Pick<ChangesService, "listChanges">;
  shapings: Pick<ShapingsService, "listShapings" | "changeIssues">;
  stamps: Pick<BoardStamps, "stamp">;
};

/** The board of a project from a fixed number of reads, whatever the row count. */
export function createBoardService({ changes, shapings, stamps }: BoardServiceDeps): BoardService {
  const version = async (projectId: ProjectId): Promise<string> => String(stamps.stamp(projectId));
  return {
    version,
    async read(projectId) {
      // The stamp first: an event during the reads only makes the board look stale, so it is re-read.
      const stamp = await version(projectId);
      const [rows, issues, shapingRows] = await Promise.all([
        changes.listChanges(projectId),
        shapings.changeIssues(projectId),
        shapings.listShapings(projectId),
      ]);
      return {
        version: stamp,
        changes: changeGroups(rows, issues),
        shapings: shapingGroups(shapingRows),
      };
    },
  };
}
