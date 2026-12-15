import { domainError, err, ok, type DomainError, type Result } from "@livespec/contracts";
import type { Input, InputClass, InputState } from "./values.ts";

/** A notice is informational: it never starts a turn on its own. */
export const wakes = (c: InputClass): boolean => c !== "notice";

/** States whose Inputs move with their session on transfer. Single source for the store query. */
export const TRANSFERABLE_STATES: readonly InputState[] = ["queued", "delivered"];

export const ACK_LINE_MAX = 200;

/** One trimmed line of 1–200 characters. */
export function validateAckLine(raw: string): Result<string, DomainError<"invalid-input">> {
  const line = raw.trim();
  if (line.length === 0 || line.length > ACK_LINE_MAX || /[\r\n]/.test(line)) {
    return err(
      domainError(
        "invalid-input",
        `acknowledgement line must be one line of 1-${ACK_LINE_MAX} characters`,
      ),
    );
  }
  return ok(line);
}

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
