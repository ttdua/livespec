import type { DomainError } from "@livespec/contracts";

/** Why the sandbox refuses a command; the message names no path and says what to change. */
export class SandboxRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SandboxRefusal";
  }
}

/** Marks a `DomainError` whose message is the reason of a `SandboxRefusal`. */
export const REFUSAL_DETAILS = { sandboxRefusal: true } as const;

export const isSandboxRefusal = (error: DomainError<string>): boolean =>
  error.details?.sandboxRefusal === true;
