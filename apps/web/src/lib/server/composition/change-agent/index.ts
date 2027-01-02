import type { Resolver } from "@livespec/di";
import type { MainAgentPorts } from "@livespec/mcp";
import { repliesOf } from "../shaping-agent-adapters.ts";
import { changeDraftsOf } from "./delta.ts";
import { gateOf } from "./gate.ts";
import { changeMessagesOf } from "./messages.ts";
import { changeMovesOf } from "./moves.ts";
import { changePlansOf } from "./plan.ts";
import { changeQuestionOf } from "./question.ts";
import { changeStatesOf } from "./states.ts";

/** Binds the main agent tool ports to the services; each service resolves at the call. */
export function mainAgentPortsOf(r: Resolver): MainAgentPorts {
  return {
    states: changeStatesOf(r),
    drafts: changeDraftsOf(r),
    requests: { gate: gateOf(r), question: changeQuestionOf(r) },
    plans: changePlansOf(r),
    moves: changeMovesOf(r),
    messages: changeMessagesOf(r),
    replies: repliesOf(r),
  };
}
