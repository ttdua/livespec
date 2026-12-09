import { domainError, err, ok, type Async, type ProjectId } from "@livespec/contracts";
import { validateLimits } from "../domain/limits.ts";
import type { Limits } from "../domain/values.ts";
import { inUnit, readRepos, type McpLibraryDeps } from "./deps.ts";

export const projectNotFound = (id: ProjectId) =>
  err(domainError("project-not-found", `project ${id} does not exist`));
const serverNotFound = (name: string) =>
  err(domainError("server-not-found", `server ${name} is not in the library`));

export async function optIn(
  deps: McpLibraryDeps,
  q: { projectId: ProjectId; name: string; limits: Partial<Limits> },
): Async<Limits, "project-not-found" | "server-not-found" | "invalid-setting"> {
  if (!(await deps.projects.exists(q.projectId))) return projectNotFound(q.projectId);
  if ((await readRepos(deps.db).servers.serverByName(q.name)) === undefined) {
    return serverNotFound(q.name);
  }
  const limits = validateLimits(q.limits);
  if (!limits.ok) return limits;
  return inUnit(deps, async (repo) => {
    if ((await repo.servers.serverByName(q.name)) === undefined) return serverNotFound(q.name);
    await repo.optIns.upsertOptIn(q.projectId, q.name, limits.value);
    return ok(limits.value);
  });
}

export async function optOut(
  deps: McpLibraryDeps,
  q: { projectId: ProjectId; name: string },
): Async<void, "project-not-found" | "server-not-found"> {
  if (!(await deps.projects.exists(q.projectId))) return projectNotFound(q.projectId);
  return inUnit(deps, async (repo) => {
    if ((await repo.servers.serverByName(q.name)) === undefined) return serverNotFound(q.name);
    await repo.optIns.deleteOptIn(q.projectId, q.name);
    return ok(undefined);
  });
}
