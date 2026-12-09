import { ok, type Async, type AgentId, type ProjectId } from "@livespec/contracts";
import { validateDenial } from "../domain/denials.ts";
import type { Denial, RuntimeReport } from "../domain/values.ts";
import { inUnit, type McpLibraryDeps } from "./deps.ts";
import { projectNotFound } from "./opt-ins.ts";

export async function reportRuntimeTools(
  deps: McpLibraryDeps,
  agentId: AgentId,
  report: RuntimeReport,
): Promise<void> {
  const at = deps.clock.now().toISOString();
  await inUnit(deps, (repo) => repo.reports.saveReport(agentId, at, report));
}

export async function deny(
  deps: McpLibraryDeps,
  projectId: ProjectId,
  denial: Denial,
): Async<void, "project-not-found" | "invalid-setting"> {
  if (!(await deps.projects.exists(projectId))) return projectNotFound(projectId);
  const checked = validateDenial(denial);
  if (!checked.ok) return checked;
  await inUnit(deps, (repo) => repo.denials.addDenial(projectId, checked.value));
  return ok(undefined);
}

export async function allow(
  deps: McpLibraryDeps,
  projectId: ProjectId,
  denial: Denial,
): Async<void, "project-not-found"> {
  if (!(await deps.projects.exists(projectId))) return projectNotFound(projectId);
  await inUnit(deps, (repo) => repo.denials.removeDenial(projectId, denial));
  return ok(undefined);
}
