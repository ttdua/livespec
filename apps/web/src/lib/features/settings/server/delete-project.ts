import { domainError, err, type Async, type ProjectId } from "@livespec/contracts";
import type { Holder, Project, ProjectService } from "@livespec/projects";

export type ProjectHolders = {
  holders(projectId: ProjectId): Promise<readonly Holder[]>;
};

export type DeleteProjectDeps = {
  projects: Pick<ProjectService, "remove">;
  holders: ProjectHolders;
};

/** Removes a project unless work is in progress on it; files and other modules' data stay. */
export async function deleteProject(
  deps: DeleteProjectDeps,
  id: ProjectId,
): Async<Project, "project-held" | "project-not-found"> {
  const holders = await deps.holders.holders(id);
  if (holders.length > 0) {
    const list = holders.map((h) => `${h.kind} ${h.title ?? h.id}`).join(", ");
    return err(
      domainError(
        "project-held",
        `The project cannot be deleted while work is in progress: ${list}`,
        { holders },
      ),
    );
  }
  return deps.projects.remove(id);
}
