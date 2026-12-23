import { domainError, type DomainError, type EventOf, type ProjectId } from "@livespec/contracts";
import type { DecideContext } from "./decide.ts";
import {
  DEFAULT_PROJECT_SETTINGS,
  type HistoryEntry,
  type Holder,
  type NewProjectInput,
  type Project,
  type ProjectSettings,
} from "./values.ts";

/** Clone location under the projects root; a trailing `/` on the root is ignored. */
export function clonePathFor(root: string, owner: string, name: string): string {
  return `${root.replace(/\/+$/, "")}/${owner}/${name}`;
}

export function createProject(
  input: NewProjectInput,
  projectsRoot: string,
  projectId: ProjectId,
  ctx: DecideContext,
): { project: Project; history: HistoryEntry<ProjectSettings>; event: EventOf<"project.added"> } {
  const settings: ProjectSettings = {
    ...DEFAULT_PROJECT_SETTINGS,
    connection: input.connection,
    orchestratorModel: input.orchestratorModel,
  };
  const { host, owner, name } = input.repo;
  const project: Project = {
    id: projectId,
    repo: input.repo,
    integrationBranch: input.integrationBranch,
    clonePath: clonePathFor(projectsRoot, owner, name),
    createdAt: ctx.now,
    settings: { version: 1, value: settings },
  };
  return {
    project,
    history: { version: 1, settings, changed: [], changedAt: ctx.now },
    event: {
      id: ctx.eventId,
      type: "project.added",
      occurredAt: ctx.now,
      projectId,
      payload: { repo: { host, owner, name } },
    },
  };
}

export function projectRemoved(project: Project, ctx: DecideContext): EventOf<"project.removed"> {
  const { host, owner, name } = project.repo;
  return {
    id: ctx.eventId,
    type: "project.removed",
    occurredAt: ctx.now,
    projectId: project.id,
    payload: { repo: { host, owner, name } },
  };
}

/** The refusal of a removal while work is in progress; names every holder by title, else id. */
export function projectHeld(holders: readonly Holder[]): DomainError<"project-held"> {
  const list = holders.map((h) => `${h.kind} ${h.title ?? h.id}`).join(", ");
  return domainError(
    "project-held",
    `The project cannot be deleted while work is in progress: ${list}`,
    { holders },
  );
}
