import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import type { SessionBinding } from "../domain/binding.ts";
import type { ToolRegistry } from "../services/registry.ts";
import type { ToolCalls } from "../services/tool-calls.ts";
import { toCallToolResult } from "./call-result.ts";

/** One SDK server per request, bound to the caller's session. */
export function buildServer(
  binding: SessionBinding,
  registry: ToolRegistry,
  calls: ToolCalls,
): Server {
  const server = new Server({ name: "livespec", version: "1" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: registry.list(binding.role).map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema as { type: "object"; [key: string]: unknown },
    })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request) =>
    toCallToolResult(await calls.call(binding, request.params.name, request.params.arguments)),
  );
  return server;
}
