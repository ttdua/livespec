import type { MainAgentPorts } from "../change-ports.ts";
import type { AnyTool } from "../domain/tool.ts";
import { createChangeDraftTools } from "./change-drafts.ts";
import { createChangeMessageTools } from "./change-messages.ts";
import { createChangeRequestTools } from "./change-requests.ts";
import { changeStateCheck } from "./change-state.ts";
import { replyTool } from "./reply.ts";

/** The tools of the main agent of a change, for the role `main` only. */
export function createMainAgentTools(ports: MainAgentPorts): readonly AnyTool[] {
  return [
    ...createChangeDraftTools(ports),
    ...createChangeRequestTools(ports),
    replyTool(["main"], changeStateCheck(ports.states, "reply_to_request"), ports.replies),
    ...createChangeMessageTools(ports),
  ];
}
