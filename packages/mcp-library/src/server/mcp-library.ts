import type { McpLibrary } from "../ports.ts";
import { checkServer } from "./check.ts";
import type { McpLibraryDeps } from "./deps.ts";
import { optIn, optOut } from "./opt-ins.ts";
import { planSession } from "./plan.ts";
import { listServers, runtimeTools } from "./queries.ts";
import { allow, deny, reportRuntimeTools } from "./runtime.ts";
import { addServer, removeServer, updateServer } from "./servers.ts";
import { traced } from "./traced.ts";

export type { McpLibrary } from "../ports.ts";
export type { McpLibraryErrorCode } from "../domain/values.ts";

/** Wires the commands to the deps; each command lives in its own module. */
export function createMcpLibrary(deps: McpLibraryDeps): McpLibrary {
  const library: McpLibrary = {
    addServer: (d) => addServer(deps, d),
    updateServer: (d) => updateServer(deps, d),
    removeServer: (n) => removeServer(deps, n),
    optIn: (projectId, name, limits = {}) => optIn(deps, { projectId, name, limits }),
    optOut: (projectId, name) => optOut(deps, { projectId, name }),
    checkServer: (n) => checkServer(deps, n),
    reportRuntimeTools: (a, r) => reportRuntimeTools(deps, a, r),
    deny: (p, d) => deny(deps, p, d),
    allow: (p, d) => allow(deps, p, d),
    listServers: (p) => listServers(deps, p),
    runtimeTools: (q) => runtimeTools(deps, q),
    planSession: (r) => planSession(deps, r),
  };
  return traced(deps.tracer, library);
}
