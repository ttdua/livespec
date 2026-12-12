import type { AgentId, ProjectId } from "@livespec/contracts";
import { isForgeName } from "../domain/flags.ts";
import type { Denial, DeniedFor, LibraryServerView, RuntimeView } from "../domain/values.ts";
import { readRepos, type McpLibraryDeps } from "./deps.ts";

/** Two queries with a project (servers, opt-ins), one without. */
export async function listServers(
  deps: McpLibraryDeps,
  projectId?: ProjectId,
): Promise<readonly LibraryServerView[]> {
  const repo = readRepos(deps.db);
  const servers = await repo.servers.servers();
  const optIns = new Map(
    projectId === undefined
      ? []
      : (await repo.optIns.optInsFor(projectId)).map((o) => [o.serverName, o] as const),
  );
  return servers.map((s) => {
    const o = optIns.get(s.name);
    return { ...s, optIn: o === undefined ? null : { roles: o.roles, phaseKinds: o.phaseKinds } };
  });
}

function deniedFor(denials: readonly Denial[], kind: Denial["kind"], name: string): DeniedFor {
  const hits = denials.filter((d) => d.kind === kind && d.name === name);
  if (hits.length === 0) return null;
  if (hits.some((d) => d.role === null)) return "all";
  return hits.flatMap((d) => (d.role === null ? [] : [d.role]));
}

/** Two queries: the agent's report and the project's denials. */
export async function runtimeTools(
  deps: McpLibraryDeps,
  q: { projectId: ProjectId; agentId: AgentId },
): Promise<RuntimeView> {
  const repo = readRepos(deps.db);
  const stored = await repo.reports.report(q.agentId);
  const denials = await repo.denials.denials(q.projectId);
  const report = stored?.report ?? { servers: [], tools: [] };
  const reportedTools = new Set([
    ...report.tools,
    ...report.servers.flatMap((s) => s.tools.map((t) => `mcp__${s.name}__${t}`)),
  ]);
  const reportedServers = new Set(report.servers.map((s) => s.name));
  const unmatched = denials.filter((d) =>
    d.kind === "server" ? !reportedServers.has(d.name) : !reportedTools.has(d.name),
  );
  return {
    reportedAt: stored?.reportedAt ?? null,
    servers: report.servers.map((s) => ({
      name: s.name,
      tools: s.tools,
      flagged: isForgeName(s.name),
      deniedFor: deniedFor(denials, "server", s.name),
    })),
    tools: report.tools.map((name) => ({ name, deniedFor: deniedFor(denials, "tool", name) })),
    unmatched,
  };
}
