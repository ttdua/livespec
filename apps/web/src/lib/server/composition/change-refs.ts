import type { ChangeRepository } from "@livespec/changes";
import type { ChangeId, ProjectId } from "@livespec/contracts";
import type { ProjectService } from "@livespec/projects";
import type { ChangeRef } from "@livespec/repo-git";
import { changeRef } from "./main-session-request.ts";

/** A change's worktree reference with its project. */
export type ChangeLocation = { readonly projectId: ProjectId; readonly ref: ChangeRef };

/** Where a change lives; `undefined` for an unknown change or project. */
export type ChangeRefs = (changeId: ChangeId) => Promise<ChangeLocation | undefined>;

/** The change's worktree reference from its project's clone path, as the main session opens it. */
export function changeRefsOf(
  changes: Pick<ChangeRepository, "get">,
  projects: Pick<ProjectService, "get">,
): ChangeRefs {
  return async (changeId) => {
    const change = await changes.get(changeId);
    if (change === undefined) return undefined;
    const project = await projects.get(change.projectId);
    if (!project.ok) return undefined;
    return { projectId: change.projectId, ref: changeRef(project.value, change) };
  };
}
