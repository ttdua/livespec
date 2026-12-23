import { domainError, err, ok, type Async, type ProjectId } from "@livespec/contracts";
import type { SubjectStatus } from "@livespec/mcp";
import type { OrchestratorDeps } from "./deps.ts";
import type { OpenUnit } from "./ports.ts";

const withChangeIssues = (
  units: readonly OpenUnit[],
  issuesOf: ReadonlyMap<string, readonly number[]>,
): readonly OpenUnit[] =>
  units.map((unit) => {
    const issues = issuesOf.get(unit.id);
    return issues === undefined ? unit : { ...unit, issues };
  });

/** Status of a project for the orchestrator: open requests plus unfinished changes and Shapings. */
export async function projectStatus(
  deps: OrchestratorDeps,
  projectId: ProjectId,
): Async<SubjectStatus, "project-not-found"> {
  const project = await deps.projects.get(projectId);
  if (project === undefined) {
    return err(domainError("project-not-found", `project ${projectId} not found`, { projectId }));
  }
  const [changes, issues, shapings, requests] = await Promise.all([
    deps.changes.listOpen(projectId),
    deps.changeIssues(projectId),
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
    units: [...withChangeIssues(changes, issues), ...shapings],
    allowedActions: [],
  });
}
