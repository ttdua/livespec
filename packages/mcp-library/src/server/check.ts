import { domainError, err, ok, type Async } from "@livespec/contracts";
import { maskSecrets } from "../domain/mask.ts";
import { missingVariables, resolveServer } from "../domain/plan.ts";
import type { ServerCheck } from "../domain/values.ts";
import { DEFAULT_CHECK_TIMEOUT_MS, inUnit, readRepos, type McpLibraryDeps } from "./deps.ts";
import { resolveVariables } from "./variables.ts";

async function runCheck(
  deps: McpLibraryDeps,
  def: Parameters<typeof resolveServer>[0],
): Promise<ServerCheck> {
  const checkedAt = deps.clock.now().toISOString();
  const values = await resolveVariables(deps, def.variables);
  const missing = missingVariables(def, values);
  if (missing.length > 0) {
    return {
      outcome: "missing-variable",
      message: `missing variables: ${missing.join(", ")}`,
      missing,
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
      outcome: code as ServerCheck["outcome"],
      message: maskSecrets(message, secrets),
      missing: [],
      tools: [],
      checkedAt,
    };
  }
  const tools = probed.value.map((t) => ({
    name: maskSecrets(t.name, secrets),
    description: maskSecrets(t.description, secrets),
  }));
  return { outcome: "ok", message: "", missing: [], tools, checkedAt };
}

/** Probes outside any unit (a check can take seconds), then stores the result in one unit. */
export async function checkServer(
  deps: McpLibraryDeps,
  name: string,
): Async<ServerCheck, "server-not-found"> {
  const stored = await readRepos(deps.db).servers.serverByName(name);
  if (stored === undefined) {
    return err(domainError("server-not-found", `server ${name} is not in the library`));
  }
  const check = await runCheck(deps, stored);
  const saved = await inUnit(deps, async (repo) => {
    if ((await repo.servers.serverByName(name)) === undefined) return false;
    await repo.servers.saveCheck(name, check);
    return true;
  });
  if (!saved) return err(domainError("server-not-found", `server ${name} is not in the library`));
  if (check.outcome !== "ok") {
    deps.logger.warn("mcp server check failed", { server: name, outcome: check.outcome });
  }
  return ok(check);
}
