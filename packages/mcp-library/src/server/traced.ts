import type { DomainError, Result, Tracer } from "@livespec/contracts";
import type { McpLibrary } from "../ports.ts";

const isResult = (v: unknown): v is Result<unknown, DomainError<string>> =>
  typeof v === "object" && v !== null && "ok" in v;

/** Runs `fn` in a span `mcp_library.<command>`; a refused result sets `error.code`. */
function inSpan<T>(tracer: Tracer, command: string, fn: () => Promise<T>): Promise<T> {
  return tracer.span(`mcp_library.${command}`, async (span) => {
    const result = await fn();
    if (isResult(result) && !result.ok) span.setAttribute("error.code", result.error.code);
    return result;
  });
}

/** Wraps every library command in its span. */
export function traced(tracer: Tracer, inner: McpLibrary): McpLibrary {
  return {
    addServer: (d) => inSpan(tracer, "addServer", () => inner.addServer(d)),
    updateServer: (d) => inSpan(tracer, "updateServer", () => inner.updateServer(d)),
    removeServer: (n) => inSpan(tracer, "removeServer", () => inner.removeServer(n)),
    optIn: (p, n, l) => inSpan(tracer, "optIn", () => inner.optIn(p, n, l)),
    optOut: (p, n) => inSpan(tracer, "optOut", () => inner.optOut(p, n)),
    checkServer: (n) => inSpan(tracer, "checkServer", () => inner.checkServer(n)),
    reportRuntimeTools: (a, r) =>
      inSpan(tracer, "reportRuntimeTools", () => inner.reportRuntimeTools(a, r)),
    deny: (p, d) => inSpan(tracer, "deny", () => inner.deny(p, d)),
    allow: (p, d) => inSpan(tracer, "allow", () => inner.allow(p, d)),
    listServers: (p) => inSpan(tracer, "listServers", () => inner.listServers(p)),
    runtimeTools: (q) => inSpan(tracer, "runtimeTools", () => inner.runtimeTools(q)),
    planSession: (r) => inSpan(tracer, "planSession", () => inner.planSession(r)),
  };
}
