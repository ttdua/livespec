import type { Logger } from "@livespec/contracts";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { ToolRegistry } from "../services/registry.ts";
import type { SessionTokens } from "../services/session-tokens.ts";
import type { ToolCalls } from "../services/tool-calls.ts";
import { parseBearer } from "./bearer.ts";
import { buildServer } from "./mcp-server.ts";

export type McpHandlerDeps = {
  tokens: SessionTokens;
  registry: ToolRegistry;
  calls: ToolCalls;
  logger: Logger;
};

export function createMcpHandler({
  tokens,
  registry,
  calls,
  logger,
}: McpHandlerDeps): (request: Request) => Promise<Response> {
  return async (request) => {
    if (request.method !== "POST") {
      return new Response(null, { status: 405, headers: { allow: "POST" } });
    }
    const token = parseBearer(request.headers.get("authorization"));
    const binding = token === undefined ? undefined : tokens.resolve(token);
    if (binding === undefined) {
      logger.warn("mcp request rejected: missing or invalid bearer token");
      return new Response(null, { status: 401, headers: { "www-authenticate": "Bearer" } });
    }
    const server = buildServer(binding, registry, calls);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    try {
      await server.connect(transport);
      return await transport.handleRequest(request);
    } finally {
      await server.close();
    }
  };
}
