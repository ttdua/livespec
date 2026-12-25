import { domainError, err, ok, type Async, type ProjectId } from "@livespec/contracts";
import type { SubjectStatus } from "@livespec/mcp";
import type { OrchestratorDeps } from "./deps.ts";
import type { OpenUnit, WaitingRequest } from "./ports.ts";

/** What waits or runs in a project; `title` is its `owner/name`. */
export type OpenItems = Readonly<{
  title: string;
  requests: readonly WaitingRequest[];
  /** Changes that are not closed, with the issues each handles. */
  changes: readonly OpenUnit[];
  shapings: readonly OpenUnit[];
}>;

const withChangeIssues = (
  units: readonly OpenUnit[],
  issuesOf: ReadonlyMap<string, readonly number[]>,
): readonly OpenUnit[] =>
  units.map((unit) => {
    const issues = issuesOf.get(unit.id);
    return issues === undefined ? unit : { ...unit, issues };
  });

/** The open items of a project, read in a fixed number of queries; undefined for an unknown one. */
export async function openItems(
  deps: OrchestratorDeps,
  projectId: ProjectId,
): Promise<OpenItems | undefined> {
  const project = await deps.projects.get(projectId);
  if (project === undefined) return undefined;
  const [changes, issues, shapings, requests] = await Promise.all([
    deps.changes.listOpen(projectId),
    deps.changeIssues(projectId),
    deps.shapings.listOpen(projectId),
    deps.requests.listWaiting(projectId),
  ]);
  return {
    title: `${project.repo.owner}/${project.repo.name}`,
    requests,
    changes: withChangeIssues(changes, issues),
    shapings,
  };
}

/** Status of a project for the orchestrator: open requests plus unfinished changes and Shapings. */
export async function projectStatus(
  deps: OrchestratorDeps,
  projectId: ProjectId,
): Async<SubjectStatus, "project-not-found"> {
  const open = await openItems(deps, projectId);
  if (open === undefined) {
    return err(domainError("project-not-found", `project ${projectId} not found`, { projectId }));
  }
  return ok({
    subject: { kind: "project", id: projectId, title: open.title },
    phase: "",
    status: "",
    openRequests: open.requests.map(({ id, kind, title }) => ({ id, kind, title })),
    units: [...open.changes, ...open.shapings].map(({ id, title, status, issues }) => ({
      id,
      title,
      status,
      ...(issues === undefined ? {} : { issues }),
    })),
    allowedActions: [],
  });
}
