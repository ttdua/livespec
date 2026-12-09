import { ok, type Async, type AgentId, type ProjectId } from "@livespec/contracts";
import { validateDenial } from "../domain/denials.ts";
import { sanitizeReport } from "../domain/report.ts";
import type { Denial, RuntimeReport } from "../domain/values.ts";
import { inUnit, type McpLibraryDeps } from "./deps.ts";
import { projectNotFound } from "./errors.ts";

export async function reportRuntimeTools(
  deps: McpLibraryDeps,
  agentId: AgentId,
  report: RuntimeReport,
): Promise<void> {
  const at = deps.clock.now().toISOString();
  const { report: clean, dropped } = sanitizeReport(report);
  for (const name of dropped)
    deps.logger.warn("dropped invalid runtime name", { agent: agentId, name });
  await inUnit(deps, (repo) => repo.reports.saveReport(agentId, at, clean));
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
