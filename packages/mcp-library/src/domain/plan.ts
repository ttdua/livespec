import type { McpServerSpec, PhaseKind, SessionRole } from "@livespec/contracts";
import { admits } from "./limits.ts";
import {
  PLACEHOLDER,
  type Denial,
  type Limits,
  type RuntimeReport,
  type ServerDefinition,
  type SessionPlan,
  type SkippedServer,
} from "./values.ts";

export type PlanInput = {
  servers: readonly { def: ServerDefinition; limits: Limits }[];
  values: ReadonlyMap<string, string>;
  report: RuntimeReport | null;
  denials: readonly Denial[];
  role: SessionRole;
  phaseKind?: PhaseKind;
  baseTools: readonly string[];
};

type Selection = Pick<PlanInput, "servers" | "denials" | "role" | "phaseKind">;

const serverPattern = (name: string) => `mcp__${name}__*`;
const unique = (items: readonly string[]) => [...new Set(items)];

export function missingVariables(
  d: ServerDefinition,
  values: ReadonlyMap<string, string>,
): string[] {
  return d.variables.filter((v) => !values.has(v));
}

const substitute = (template: string, values: ReadonlyMap<string, string>) =>
  template.replace(PLACEHOLDER, (_m, name: string) => values.get(name) ?? "");

export function resolveServer(
  d: ServerDefinition,
  values: ReadonlyMap<string, string>,
): McpServerSpec {
  const t = d.transport;
  if (t.kind === "stdio") {
    const env = Object.fromEntries(d.variables.map((v) => [v, values.get(v) ?? ""]));
    return { transport: "stdio", name: d.name, command: t.command, args: t.args, env };
  }
  const headers = Object.fromEntries(
    Object.entries(t.headers).map(([k, v]) => [k, substitute(v, values)]),
  );
  return { transport: "http", name: d.name, url: t.url, headers };
}

function admittedServers(i: Selection): ServerDefinition[] {
  return i.servers
    .filter((s) => admits(s.limits, i.role, i.phaseKind))
    .map((s) => s.def)
    .toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function appliesTo(d: Denial, role: SessionRole, kind: Denial["kind"]): boolean {
  return d.kind === kind && (d.role === null || d.role === role);
}

function deniedNames(i: Selection, kind: Denial["kind"]): ReadonlySet<string> {
  return new Set(i.denials.filter((d) => appliesTo(d, i.role, kind)).map((d) => d.name));
}

function skipDenied(
  defs: readonly ServerDefinition[],
  denied: ReadonlySet<string>,
): { kept: ServerDefinition[]; skipped: SkippedServer[] } {
  const kept = defs.filter((d) => !denied.has(d.name));
  const skipped = defs
    .filter((d) => denied.has(d.name))
    .map((d): SkippedServer => ({ name: d.name, reason: "denied" }));
  return { kept, skipped };
}

function resolveOrSkip(
  defs: readonly ServerDefinition[],
  values: ReadonlyMap<string, string>,
): { passed: McpServerSpec[]; skipped: SkippedServer[] } {
  const passed: McpServerSpec[] = [];
  const skipped: SkippedServer[] = [];
  for (const d of defs) {
    const missing = missingVariables(d, values);
    if (missing.length > 0) {
      skipped.push({ name: d.name, reason: "missing-variable", variables: missing });
    } else {
      passed.push(resolveServer(d, values));
    }
  }
  return { passed, skipped };
}

function toolLists(
  i: PlanInput,
  passed: readonly McpServerSpec[],
  deniedServers: ReadonlySet<string>,
  deniedTools: ReadonlySet<string>,
): { tools: string[]; excludeTools: string[] } {
  const report = i.report;
  const runtimeServers = (report?.servers ?? [])
    .filter((s) => !deniedServers.has(s.name))
    .map((s) => serverPattern(s.name));
  const tools = unique([
    ...i.baseTools.filter((t) => !deniedTools.has(t)),
    ...passed.map((s) => serverPattern(s.name)),
    ...runtimeServers,
    ...(report?.tools ?? []).filter((t) => !deniedTools.has(t)),
  ]);
  const excludeTools = unique([...deniedTools, ...[...deniedServers].map(serverPattern)]);
  return { tools, excludeTools };
}

/** Admitted, non-denied server definitions: the only ones whose variables are resolved. */
export function serversToResolve(i: Selection): ServerDefinition[] {
  return skipDenied(admittedServers(i), deniedNames(i, "server")).kept;
}

export function buildPlan(i: PlanInput): SessionPlan {
  const deniedServers = deniedNames(i, "server");
  const deniedTools = deniedNames(i, "tool");
  const { kept, skipped: denied } = skipDenied(admittedServers(i), deniedServers);
  const { passed, skipped: unresolved } = resolveOrSkip(kept, i.values);
  const lists = toolLists(i, passed, deniedServers, deniedTools);
  return { mcpServers: passed, ...lists, skipped: [...denied, ...unresolved] };
}
