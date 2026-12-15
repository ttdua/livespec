import { err, ok, type Result, type ShapingId } from "@livespec/contracts";
import type { SessionBinding } from "../domain/binding.ts";
import type { ShapingStates } from "../shaping-ports.ts";

const refuse = (message: string) => err({ message });

/**
 * Mirrors `checkRecording` of `@livespec/shapings` (kept in step by
 * tests/repo/shaping-state-parity.test.ts); refuses with the first reason.
 */
export async function checkShapingState(
  states: ShapingStates,
  binding: SessionBinding,
  opts: { allowInReview: boolean },
): Promise<Result<ShapingId, { message: string }>> {
  if (binding.subject.kind !== "shaping") return refuse("this session is not bound to a Shaping");
  const id = binding.subject.id;
  const view = await states.read(id);
  if (view === undefined) return refuse("the shaping was not found");
  if (view.stage === "queued") return refuse("the shaping is queued");
  if (view.stage !== "active") return refuse("the shaping is closed");
  if (view.inReview && !opts.allowInReview) return refuse("the brief is in review");
  return ok(id);
}
