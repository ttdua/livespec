import type { Logger } from "@livespec/contracts";
import type { Connection, TokenSource } from "@livespec/forge";
import type { Project, ProjectService } from "@livespec/projects";
import type { RepoWorkspace } from "@livespec/repo-git";
import type { CloneJobStore } from "./clone-job-store.ts";
import { cloneUrl } from "./clone-url.ts";

export type CloneJobDeps = {
  tokens: TokenSource;
  workspace: Pick<RepoWorkspace, "openProject">;
  projects: Pick<ProjectService, "discard">;
  store: CloneJobStore;
  logger: Logger;
};

/**
 * The projects root a stored project was built with. Coupled to ProjectService, which builds
 * `clonePath` as `<projectsRoot>/<owner>/<name>`; a mismatch yields undefined (the job fails).
 */
function rootOf(project: Project): string | undefined {
  const suffix = `/${project.repo.owner}/${project.repo.name}`;
  return project.clonePath.endsWith(suffix)
    ? project.clonePath.slice(0, -suffix.length)
    : undefined;
}

type Failure = { code: string; cancelled: boolean };

async function clone(
  d: CloneJobDeps,
  project: Project,
  connection: Connection,
  signal: AbortSignal,
): Promise<Failure | undefined> {
  const token = await d.tokens.token(connection);
  if (!token.ok) return { code: token.error.code, cancelled: false };
  const { owner, name } = project.repo;
  const root = rootOf(project);
  if (root === undefined) return { code: "invalid-name", cancelled: false };
  const opened = await d.workspace.openProject(
    { root, owner, repo: name },
    {
      url: cloneUrl(connection, { owner, name }),
      auth: { username: connection.user, token: token.value },
      signal,
      events: { projectId: project.id, host: connection.host },
    },
  );
  if (opened.ok) return undefined;
  return { code: opened.error.code, cancelled: opened.error.details?.cancelled === true };
}

async function attempt(
  d: CloneJobDeps,
  project: Project,
  connection: Connection,
  signal: AbortSignal,
): Promise<Failure | undefined> {
  try {
    return await clone(d, project, connection, signal);
  } catch (error) {
    d.logger.error("clone job crashed", {
      projectId: project.id,
      error: error instanceof Error ? error.name : "unknown",
    });
    return { code: "unavailable", cancelled: false };
  }
}

async function removeProject(d: CloneJobDeps, project: Project): Promise<void> {
  try {
    const removed = await d.projects.discard(project.id);
    if (!removed.ok) {
      d.logger.error("clone job could not remove its project", {
        projectId: project.id,
        code: removed.error.code,
      });
    }
  } catch (error) {
    d.logger.error("clone job could not remove its project", {
      projectId: project.id,
      error: error instanceof Error ? error.name : "unknown",
    });
  }
}

/**
 * Clones the project and records the outcome in the store. On an error the project is removed
 * before the outcome is published, so a watcher never sees a failed job whose project remains.
 */
export async function runCloneJob(
  d: CloneJobDeps,
  project: Project,
  connection: Connection,
): Promise<void> {
  let end: () => void = () => {};
  const done = new Promise<void>((resolve) => {
    end = resolve;
  });
  const signal = d.store.begin(project.id, done);
  try {
    const failure = await attempt(d, project, connection, signal);
    if (failure === undefined) return d.store.finish(project.id, "succeeded");
    await removeProject(d, project);
    d.store.finish(project.id, failure.cancelled ? "cancelled" : { failed: failure.code });
  } finally {
    end();
  }
}
