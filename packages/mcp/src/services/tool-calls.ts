import type { Clock, Logger, Tracer } from "@livespec/contracts";
import type { SessionBinding } from "../domain/binding.ts";
import type { AuditLog, CallOutcome } from "../ports.ts";
import { execute } from "./execute.ts";
import type { ToolRegistry } from "./registry.ts";

export type { CallOutcome };

export type ToolCallResult =
  | { outcome: "ok"; data: unknown }
  | { outcome: "invalid"; issues: readonly { path: string; message: string }[] }
  | { outcome: "refused"; message: string }
  | { outcome: "unavailable"; message: string }
  | { outcome: "failed"; code: string; message: string }
  | { outcome: "error"; message: string };

export type ToolCalls = {
  call(binding: SessionBinding, name: string, rawArgs: unknown): Promise<ToolCallResult>;
};

const NAME_MAX = 100;

export function createToolCalls(deps: {
  registry: ToolRegistry;
  audit: AuditLog;
  logger: Logger;
  tracer: Tracer;
  clock: Clock;
}): ToolCalls {
  const { registry, audit, logger, tracer, clock } = deps;

  return {
    call(binding, rawName, rawArgs) {
      const name = rawName.slice(0, NAME_MAX);
      return tracer.span(
        "mcp.tool_call",
        async (span) => {
          const calledAt = clock.now();
          let result: ToolCallResult;
          try {
            result = await execute(registry, binding, name, rawArgs);
          } catch (error) {
            logger.error("tool call threw", { tool: name, error });
            result = { outcome: "error", message: "internal error" };
          }
          const durationMs = clock.now().getTime() - calledAt.getTime();
          span.setAttribute("mcp.outcome", result.outcome);
          const fields = {
            "mcp.tool": name,
            "mcp.role": binding.role,
            "project.id": binding.projectId,
            "mcp.outcome": result.outcome,
            durationMs,
          };
          logger.debug("tool call", fields);
          try {
            await audit.record({
              sessionId: binding.sessionId,
              projectId: binding.projectId,
              role: binding.role,
              tool: name,
              outcome: result.outcome,
              ...(result.outcome === "failed" ? { errorCode: result.code } : {}),
              durationMs,
              calledAt,
            });
          } catch (error) {
            logger.error("audit record failed", { tool: name, error });
          }
          return result;
        },
        { "mcp.tool": name, "mcp.role": binding.role, "project.id": binding.projectId },
      );
    },
  };
}
