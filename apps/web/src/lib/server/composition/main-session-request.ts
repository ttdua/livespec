import { dirname } from "node:path";
import type { Change, ChangeRepository } from "@livespec/changes";
import type { ChangeId, Logger, ProjectId } from "@livespec/contracts";
import { workBrief } from "@livespec/decider";
import type { Project, ProjectService } from "@livespec/projects";
import type { RepoWorkspace } from "@livespec/repo-git";
import type { OpenSessionRequest } from "@livespec/session-pool/server";

export type MainSessionRequestDeps = {
  /** Read through the repository: the changes service owns the main sessions adapter. */
  readonly changes: Pick<ChangeRepository, "get">;
  readonly projects: Pick<ProjectService, "get">;
  readonly workspace: Pick<RepoWorkspace, "openChange">;
  readonly logger: Logger;
};

export type MainSessionRequest = (r: {
  projectId: ProjectId;
  changeId: ChangeId;
  generation: number;
}) => Promise<OpenSessionRequest | undefined>;

type Started = Extract<Change["state"], { stage: "started" }>;

/** The clone lives at `<root>/<owner>/<name>`; the workspace takes the root apart from the names. */
export const changeRef = (project: Project, change: Pick<Change, "name">) => ({
  root: dirname(dirname(project.clonePath)),
  owner: project.repo.owner,
  repo: project.repo.name,
  change: change.name,
});

function requestOf(
  change: Change,
  state: Started,
  cwd: string,
  generation: number,
): OpenSessionRequest {
  const phase = state.phase.kind;
  return {
    projectId: change.projectId,
    subject: { kind: "change", id: change.id },
    role: "main",
    cwd,
    work: { kind: "main", phase, areas: [], ui: false },
    phaseKind: phase,
    generation,
    taskId: `change:${change.id}`,
    priority: change.priority,
    pack: { versionId: state.pin.versionId, phaseId: state.phase.phaseId },
    brief: workBrief({ kind: "change-main", name: change.name, ...change.context }),
  };
}

/**
 * Builds the open request of a change's main session in the change worktree, opened from the
 * project's integration branch. Any failure → `undefined`, so the change keeps waiting for it.
 */
export function mainSessionRequest(deps: MainSessionRequestDeps): MainSessionRequest {
  return async ({ projectId, changeId, generation }) => {
    const change = await deps.changes.get(changeId);
    if (change === undefined) return undefined;
    const state = change.state;
    if (state.stage !== "started") return undefined;
    const project = await deps.projects.get(projectId);
    if (!project.ok) return undefined;
    const opened = await deps.workspace.openChange(changeRef(project.value, change), {
      from: project.value.integrationBranch,
    });
    if (!opened.ok) {
      deps.logger.warn("change worktree not opened", { changeId, code: opened.error.code });
      return undefined;
    }
    return requestOf(change, state, opened.value.path, generation);
  };
}
