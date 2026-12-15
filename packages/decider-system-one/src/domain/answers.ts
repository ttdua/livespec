import { domainError, err, type DomainError, type Result } from "@livespec/contracts";

export type Invalid = DomainError<"invalid-answer">;
export type Answers = Readonly<Record<string, unknown>>;

export function invalid(what: string): Result<never, Invalid> {
  return err(domainError("invalid-answer", `System One answer is invalid: ${what}`));
}

export const inUnit = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
