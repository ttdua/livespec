import { err, ok, type Result } from "@livespec/contracts";

import type { ChangeCaller, ChangeStates } from "../change-ports.ts";
import type { SessionBinding } from "../domain/binding.ts";
import { changeToolRefusal, type MainAgentTool } from "../domain/change-tools.ts";
import type { ToolContext } from "../domain/tool.ts";

const refuse = (message: string) => err({ message });

const callerIn = ({ sessionId, projectId, subject }: SessionBinding): ChangeCaller | undefined =>
  subject.kind === "change" ? { sessionId, projectId, changeId: subject.id } : undefined;

/** Whether `tool` may run for the change of `binding`; refuses with the first reason. */
export async function checkChangeState(
  states: ChangeStates,
  binding: SessionBinding,
  tool: MainAgentTool,
): Promise<Result<void, { message: string }>> {
  const caller = callerIn(binding);
  if (caller === undefined) return refuse("this session is not bound to a change");
  const state = await states.read(caller.changeId);
  if (state === undefined) return refuse("the change was not found");
  const refusal = changeToolRefusal(tool, state);
  return refusal === undefined ? ok(undefined) : refuse(refusal);
}

/** The state check of `tool` as a tool definition takes it. */
export function changeStateCheck(states: ChangeStates, tool: MainAgentTool) {
  return (ctx: ToolContext) => checkChangeState(states, ctx.binding, tool);
}

/**
 * The caller of a tool whose state check passed.
 *
 * @throws when the binding names no change.
 */
export function changeCallerOf(ctx: ToolContext): ChangeCaller {
  const caller = callerIn(ctx.binding);
  if (caller === undefined) throw new Error("change tool ran without a change binding");
  return caller;
}
