import { domainError, err, ok, type DomainError, type Result } from "@livespec/contracts";
import type { Input, InputClass, InputState } from "./values.ts";

/** A notice is informational: it never starts a turn on its own. */
export const wakes = (c: InputClass): boolean => c !== "notice";

/** States whose Inputs move with their session on transfer. Single source for the store query. */
export const TRANSFERABLE_STATES: readonly InputState[] = ["queued", "delivered"];

type AckRefusal = "input-not-found" | "not-an-instruction" | "not-delivered";

export function acknowledgeDecision(
  input: Input | undefined,
): Result<"acknowledge" | "already", DomainError<AckRefusal>> {
  if (input === undefined) return err(domainError("input-not-found", "input not found"));
  if (input.class !== "instruction") {
    return err(domainError("not-an-instruction", "only instructions can be acknowledged"));
  }
  if (input.state === "acknowledged") return ok("already");
  if (input.state === "queued") {
    return err(domainError("not-delivered", "input has not been delivered yet"));
  }
  return ok("acknowledge");
}
