import { domainError, err, ok, type Async, type ProjectId } from "@livespec/contracts";
import type { SubjectStatus } from "@livespec/mcp";
import type { OrchestratorDeps } from "./deps.ts";

/** Status of a project for the orchestrator: open requests plus unfinished changes and Shapings. */
export async function projectStatus(
  deps: OrchestratorDeps,
  projectId: ProjectId,
): Async<SubjectStatus, "project-not-found"> {
  const project = await deps.projects.get(projectId);
  if (project === undefined) {
    return err(domainError("project-not-found", `project ${projectId} not found`, { projectId }));
  }
  const [changes, shapings, requests] = await Promise.all([
    deps.changes.listOpen(projectId),
    deps.shapings.listOpen(projectId),
    deps.requests.listWaiting(projectId),
  ]);
  return ok({
    subject: {
      kind: "project",
      id: projectId,
      title: `${project.repo.owner}/${project.repo.name}`,
    },
    phase: "",
    status: "",
    openRequests: requests,
    units: [...changes, ...shapings],
    allowedActions: [],
  });
}
