import type { AnyTool } from "@livespec/mcp";
import type { OrchestratorDeps } from "../deps.ts";
import { postChatMessageTool } from "./post-chat-message.ts";
import { requestScopeDecisionTool } from "./request-scope-decision.ts";
import { routeMessageTool } from "./route-message.ts";
import { runUserCommandTool } from "./run-user-command.ts";

/** The four tools of role `orchestrator`, over the service's internals. */
export function createOrchestratorTools(deps: OrchestratorDeps): readonly AnyTool[] {
  return [
    routeMessageTool(deps),
    postChatMessageTool(deps),
    runUserCommandTool(deps),
    requestScopeDecisionTool(deps),
  ];
}
