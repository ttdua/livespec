import {
  createMainAgentTools,
  createSessionTokens,
  createSharedReadTools,
  createScoutTools,
  createShapingAgentTools,
  createToolCalls,
  createToolRegistry,
  type StatusReader,
} from "@livespec/mcp";
import { createMcpHandler, createSqliteAuditLog } from "@livespec/mcp/server";
import { createOrchestratorTools } from "@livespec/orchestrator/server";
import { singleton, type Registry, type Resolver } from "@livespec/di";
import { changeStatusOf } from "./change-agent/change-status.ts";
import { mainAgentPortsOf } from "./change-agent/index.ts";
import { shapingStatusOf } from "./change-agent/shaping-status.ts";
import { itemReaderOf } from "./forge-items-adapters.ts";
import { scoutAgentPortsOf } from "./scouts-adapters.ts";
import { shapingAgentPortsOf } from "./shaping-agent-adapters.ts";
import {
  ClockToken,
  ForgeItemsToken,
  LoggerToken,
  McpHandlerToken,
  OrchestratorToken,
  ProjectForgeToken,
  ReferenceSearchToken,
  SessionTokensToken,
  StoreToken,
  ToolCallsToken,
  ToolRegistryToken,
  TracerToken,
} from "./tokens.ts";
import { statusReaderBySubject } from "./orchestrator-adapters.ts";
import { OrchestratorDepsToken } from "./wire-orchestrator.ts";
import type { AppAdapters } from "./wire.ts";

/** The readers of change and Shaping status; a passed reader replaces both. */
function statusReadersOf(r: Resolver, passed: StatusReader | undefined) {
  return passed === undefined
    ? { change: changeStatusOf(r), shaping: shapingStatusOf(r) }
    : { change: passed, shaping: passed };
}

/**
 * Binds the MCP services: the shared read tools and the orchestrator tools. `get_status` of a
 * project subject answers the orchestrator's project status, that of a change or a Shaping its own
 * status unless a status reader is passed. `read_forge` uses the bound project forge and `read_item`
 * loads issues and pull requests through the forge items service. Resolving the registry never
 * opens the harness.
 */
export function bindMcp(registry: Registry, a: Pick<AppAdapters, "statusReader">): Registry {
  return registry
    .bind(
      ToolRegistryToken,
      singleton((r) => {
        const tools = createToolRegistry();
        for (const tool of [
          ...createSharedReadTools({
            status: statusReaderBySubject(
              r.resolve(OrchestratorToken),
              statusReadersOf(r, a.statusReader),
            ),
            references: itemReaderOf(r.resolve(ReferenceSearchToken), r.resolve(ForgeItemsToken)),
            projectForge: r.resolve(ProjectForgeToken),
          }),
          ...createOrchestratorTools(r.resolve(OrchestratorDepsToken)),
        ]) {
          tools.register(tool);
        }
        for (const tool of createShapingAgentTools(shapingAgentPortsOf(r))) {
          tools.register(tool);
        }
        for (const tool of createScoutTools(scoutAgentPortsOf(r))) {
          tools.register(tool);
        }
        for (const tool of createMainAgentTools(mainAgentPortsOf(r))) {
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
