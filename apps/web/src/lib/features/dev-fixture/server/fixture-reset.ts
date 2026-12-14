import type { Scope } from "@livespec/di";
import {
  AppSettingsToken,
  CloneJobsToken,
  ModelPoolsToken,
  ProjectsToken,
  RepositorySearchToken,
  StoreToken,
  TokenSourceToken,
} from "#lib/server/composition/tokens.ts";
import type { Handles } from "./handles.ts";

/** The projects root of a reset fixture; the in-memory git needs no real folder. */
export const FIXTURE_PROJECTS_ROOT = "/home/u/ls_projects";

/** Stops work first: a paused clone is released, running clone jobs end, cached listings go. */
async function stopWork(scope: Scope, handles: Handles): Promise<void> {
  handles.git.release();
  await scope.resolve(CloneJobsToken).reset();
  scope.resolve(RepositorySearchToken).invalidateAll();
}

async function clearStoredData(scope: Scope): Promise<void> {
  const projects = scope.resolve(ProjectsToken);
  for (const project of await projects.list()) await projects.remove(project.id);
  const pools = scope.resolve(ModelPoolsToken);
  for (const model of await pools.listOrchestrator()) {
    await pools.removeOrchestratorModel(model.ref.modelId);
  }
  // Dev-only delete through the store, so the forge package keeps its public API.
  await scope.resolve(StoreToken).deleteFrom("forge_connections").execute();
  scope.resolve(TokenSourceToken).clear();
}

async function restoreProjectsRoot(scope: Scope): Promise<void> {
  const settings = scope.resolve(AppSettingsToken);
  const current = await settings.get();
  if (current.value.projectsRoot === FIXTURE_PROJECTS_ROOT) return;
  const changed = await settings.change(current.version, { projectsRoot: FIXTURE_PROJECTS_ROOT });
  if (!changed.ok) throw new Error(`fixture reset: ${changed.error.message}`);
}

/**
 * Brings the composed app back to the fresh-install state: no accounts, connections, repositories,
 * projects or models, clone behaviour `succeed`, git 2.45.1 and the default projects root.
 */
export async function resetFixtureState(scope: Scope, handles: Handles): Promise<void> {
  await stopWork(scope, handles);
  handles.forge.reset();
  handles.git.reset();
  handles.environment.reset();
  handles.models.reset();
  await clearStoredData(scope);
  await restoreProjectsRoot(scope);
  handles.counters.reset();
}
