import type { Scope } from "@livespec/di";
import { McpHandlerToken } from "../composition/tokens.ts";

/** Delegates a request to the MCP handler of the request scope. */
export function serveMcp(event: { locals: { scope: Scope }; request: Request }): Promise<Response> {
  return event.locals.scope.resolve(McpHandlerToken)(event.request);
}
