import { ok } from "@livespec/contracts";
import * as v from "valibot";

import type { MainAgentPorts } from "../change-ports.ts";
import { defineTool, type AnyTool } from "../domain/tool.ts";
import { changeCallerOf, changeStateCheck } from "./change-state.ts";
import { failed } from "./port-errors.ts";
import { line } from "./schema.ts";

const ROLES = ["main"] as const;

function acknowledgeMessageTool({ states, messages }: MainAgentPorts): AnyTool {
  return defineTool({
    name: "acknowledge_message",
    description:
      "Acknowledge the oldest message of the user you have not acknowledged yet, with one line.",
    roles: ROLES,
    args: v.strictObject({ line: line(1, 200) }),
    check: changeStateCheck(states, "acknowledge_message"),
    async run(ctx, args) {
      const acked = await messages.acknowledge(changeCallerOf(ctx), args.line);
      return acked.ok ? ok(acked.value) : failed(acked.error);
    },
  });
}

function reportProgressTool({ states, messages }: MainAgentPorts): AnyTool {
  return defineTool({
    name: "report_progress",
    description:
      "Report one line of progress on the change's timeline, marked progress, ready or blocked. " +
      "It moves nothing.",
    roles: ROLES,
    args: v.strictObject({
      text: line(1, 200),
      mark: v.picklist(["progress", "ready", "blocked"]),
    }),
    check: changeStateCheck(states, "report_progress"),
    async run(ctx, args) {
      const recorded = await messages.progress(changeCallerOf(ctx), args);
      return recorded.ok ? ok({}) : failed(recorded.error);
    },
  });
}

function handBackMessageTool({ states, messages }: MainAgentPorts): AnyTool {
  return defineTool({
    name: "hand_back_message",
    description:
      "Hand a chat message that does not belong to this change back to the orchestrator, " +
      "with the reason.",
    roles: ROLES,
    args: v.strictObject({ message: line(1, 200), reason: line(1, 500) }),
    check: changeStateCheck(states, "hand_back_message"),
    async run(ctx, args) {
      const done = await messages.handBack(changeCallerOf(ctx), args.message, args.reason);
      return done.ok ? ok({}) : failed(done.error);
    },
  });
}

export function createChangeMessageTools(ports: MainAgentPorts): readonly AnyTool[] {
  return [acknowledgeMessageTool(ports), reportProgressTool(ports), handBackMessageTool(ports)];
}
