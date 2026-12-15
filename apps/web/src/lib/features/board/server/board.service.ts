import type { ChangesService } from "@livespec/changes";
import type { ProjectId } from "@livespec/contracts";
import type { ShapingsService } from "@livespec/shapings";
import { changeGroups } from "../domain/change-groups.ts";
import { shapingGroups } from "../domain/shaping-groups.ts";
import type { Board } from "../domain/types.ts";

export type BoardService = {
  read(projectId: ProjectId): Promise<Board>;
  version(projectId: ProjectId): Promise<string>;
};

export type BoardServiceDeps = {
  changes: Pick<ChangesService, "listChanges" | "boardVersion">;
  shapings: Pick<ShapingsService, "listShapings" | "shapingsVersion" | "changeIssues">;
};

/** The board of a project from a fixed number of reads, whatever the row count. */
export function createBoardService({ changes, shapings }: BoardServiceDeps): BoardService {
  const version = async (projectId: ProjectId): Promise<string> => {
    const [board, shaping] = await Promise.all([
      changes.boardVersion(projectId),
      shapings.shapingsVersion(projectId),
    ]);
    return `${board}.${shaping}`;
  };
  return {
    version,
    async read(projectId) {
      // The version first: a write in between only makes the board look stale, and the live token refreshes it.
      const v = await version(projectId);
      const [rows, issues, shapingRows] = await Promise.all([
        changes.listChanges(projectId),
        shapings.changeIssues(projectId),
        shapings.listShapings(projectId),
      ]);
      return {
        version: v,
        changes: changeGroups(rows, issues),
        shapings: shapingGroups(shapingRows),
      };
    },
  };
}
