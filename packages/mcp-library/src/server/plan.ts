import { ok, type Async } from "@livespec/contracts";
import { buildPlan, serversToResolve } from "../domain/plan.ts";
import type { PlanRequest, SessionPlan } from "../domain/values.ts";
import { readRepos, type McpLibraryDeps } from "./deps.ts";
import { projectNotFound } from "./errors.ts";
import { resolveVariables, valuesOf } from "./variables.ts";

/** Reads only; variables are resolved for admitted, non-denied servers alone. */
export async function planSession(
  deps: McpLibraryDeps,
  r: PlanRequest,
): Async<SessionPlan, "project-not-found"> {
  if (!(await deps.projects.exists(r.projectId))) return projectNotFound(r.projectId);
  const repo = readRepos(deps.db);
  const optIns = await repo.optIns.optInsFor(r.projectId);
  const library = new Map((await repo.servers.servers()).map((s) => [s.name, s]));
  const report = await repo.reports.report(r.agentId);
  const denials = await repo.denials.denials(r.projectId);
  const servers = optIns.flatMap((o) => {
    const def = library.get(o.serverName);
    return def === undefined ? [] : [{ def, limits: { roles: o.roles, phaseKinds: o.phaseKinds } }];
  });
  const toResolve = serversToResolve({
    servers,
    denials,
    role: r.role,
    ...(r.phaseKind === undefined ? {} : { phaseKind: r.phaseKind }),
  }).flatMap((d) => d.variables);
  const values = valuesOf(await resolveVariables(deps, toResolve));
  return ok(
    buildPlan({
      servers,
      values,
      report: report?.report ?? null,
      denials,
      role: r.role,
      ...(r.phaseKind === undefined ? {} : { phaseKind: r.phaseKind }),
      baseTools: r.baseTools,
    }),
  );
}
