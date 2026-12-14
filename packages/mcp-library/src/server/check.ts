import { ok, type Async } from "@livespec/contracts";
import { maskSecrets } from "../domain/mask.ts";
import { missingVariables, resolveServer } from "../domain/plan.ts";
import type { ServerCheck } from "../domain/values.ts";
import { serverNotFound } from "./errors.ts";
import { DEFAULT_CHECK_TIMEOUT_MS, inUnit, readRepos, type McpLibraryDeps } from "./deps.ts";
import { resolveVariables, valuesOf } from "./variables.ts";

async function runCheck(
  deps: McpLibraryDeps,
  def: Parameters<typeof resolveServer>[0],
): Promise<ServerCheck> {
  const checkedAt = deps.clock.now().toISOString();
  const resolved = await resolveVariables(deps, def.variables);
  const values = valuesOf(resolved);
  const variables = def.variables.map((name) => ({
    name,
    resolution: resolved.get(name)?.origin ?? ("missing" as const),
  }));
  const missing = missingVariables(def, values);
  if (missing.length > 0) {
    return {
      outcome: "missing-variable",
      message: `missing variables: ${missing.join(", ")}`,
      missing,
      variables,
      tools: [],
      checkedAt,
    };
  }
  const secrets = [...values.values()];
  const probed = await deps.probe.listTools(resolveServer(def, values), {
    timeoutMs: deps.checkTimeoutMs ?? DEFAULT_CHECK_TIMEOUT_MS,
  });
  if (!probed.ok) {
    const { code, message } = probed.error;
    return {
      outcome: code,
      message: maskSecrets(message, secrets),
      missing: [],
      variables,
      tools: [],
      checkedAt,
    };
  }
  const tools = probed.value.map((t) => ({
    name: maskSecrets(t.name, secrets),
    description: maskSecrets(t.description, secrets),
  }));
  return { outcome: "ok", message: "", missing: [], variables, tools, checkedAt };
}

/** What a probe depends on; excludes the stored check, which a concurrent check may rewrite. */
const definitionOf = (s: { name: string; transport: unknown; variables: readonly string[] }) => ({
  name: s.name,
  transport: s.transport,
  variables: s.variables,
});

/** Probes outside any unit (a check can take seconds), then stores the result in one unit. */
export async function checkServer(
  deps: McpLibraryDeps,
  name: string,
): Async<ServerCheck, "server-not-found"> {
  const stored = await readRepos(deps.db).servers.serverByName(name);
  if (stored === undefined) {
    return serverNotFound(name);
  }
  const check = await runCheck(deps, stored);
  const saved = await inUnit(deps, async (repo) => {
    const current = await repo.servers.serverByName(name);
    if (current === undefined) return "removed";
    // A definition changed during the probe: the result describes the old one, so it is not stored.
    if (JSON.stringify(definitionOf(current)) !== JSON.stringify(definitionOf(stored)))
      return "stale";
    await repo.servers.saveCheck(name, check);
    return "saved";
  });
  if (saved === "removed") return serverNotFound(name);
  if (check.outcome !== "ok") {
    deps.logger.warn("mcp server check failed", { server: name, outcome: check.outcome });
  }
  return ok(check);
}
