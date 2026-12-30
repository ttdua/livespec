import { err, ok, type Result, type ShapingId } from "@livespec/contracts";
import type { SessionBinding } from "../domain/binding.ts";
import { shapingToolRefusal, type ShapingAgentTool } from "../domain/shaping-tools.ts";
import type { ShapingStates } from "../shaping-ports.ts";

const refuse = (message: string) => err({ message });

/**
 * Whether `tool` may run for the Shaping of `binding`; refuses with the first reason.
 * Mirrors `checkRecording` of `@livespec/shapings` (kept in step by
 * tests/repo/shaping-state-parity.test.ts).
 */
export async function checkShapingState(
  states: ShapingStates,
  binding: SessionBinding,
  tool: ShapingAgentTool,
): Promise<Result<ShapingId, { message: string }>> {
  if (binding.subject.kind !== "shaping") return refuse("this session is not bound to a Shaping");
  const id = binding.subject.id;
  const view = await states.read(id);
  if (view === undefined) return refuse("the shaping was not found");
  const refusal = shapingToolRefusal(tool, view);
  return refusal === undefined ? ok(id) : refuse(refusal);
}
