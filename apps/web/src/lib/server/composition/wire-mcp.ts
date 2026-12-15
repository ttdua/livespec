import {
  createSessionTokens,
  createSharedReadTools,
  createShapingAgentTools,
  createToolCalls,
  createToolRegistry,
  unavailableProjectForge,
  unavailableStatusReader,
} from "@livespec/mcp";
import { createMcpHandler, createSqliteAuditLog } from "@livespec/mcp/server";
import { singleton, type Registry } from "@livespec/di";
import { shapingAgentPortsOf } from "./shaping-agent-adapters.ts";
import {
  ClockToken,
  LoggerToken,
  McpHandlerToken,
  ReferenceSearchToken,
  SessionTokensToken,
  StoreToken,
  ToolCallsToken,
  ToolRegistryToken,
  TracerToken,
} from "./tokens.ts";
import type { AppAdapters } from "./wire.ts";

/** Binds the MCP services; an unwired status reader or project forge answers `unavailable`. */
export function bindMcp(
  registry: Registry,
  a: Pick<AppAdapters, "statusReader" | "projectForge">,
): Registry {
  return registry
    .bind(
      ToolRegistryToken,
      singleton((r) => {
        const tools = createToolRegistry();
        for (const tool of createSharedReadTools({
          status: a.statusReader ?? unavailableStatusReader,
          references: r.resolve(ReferenceSearchToken),
          projectForge: a.projectForge ?? unavailableProjectForge,
        })) {
          tools.register(tool);
        }
        for (const tool of createShapingAgentTools(shapingAgentPortsOf(r))) {
          tools.register(tool);
        }
        return tools;
      }),
    )
    .bind(
      SessionTokensToken,
      singleton(() => createSessionTokens(), { dispose: (tokens) => tokens.clear() }),
    )
    .bind(
      ToolCallsToken,
      singleton((r) =>
        createToolCalls({
          registry: r.resolve(ToolRegistryToken),
          audit: createSqliteAuditLog(r.resolve(StoreToken)),
          logger: r.resolve(LoggerToken),
          tracer: r.resolve(TracerToken),
          clock: r.resolve(ClockToken),
        }),
      ),
    )
    .bind(
      McpHandlerToken,
      singleton((r) =>
        createMcpHandler({
          tokens: r.resolve(SessionTokensToken),
          registry: r.resolve(ToolRegistryToken),
          calls: r.resolve(ToolCallsToken),
          logger: r.resolve(LoggerToken),
        }),
      ),
    );
}
