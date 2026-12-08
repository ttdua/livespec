import type { CheckFailureCode } from "../../domain/values.ts";

/** A probe failure that already carries its check failure code. */
export class ProbeFailure extends Error {
  constructor(
    readonly code: CheckFailureCode,
    message: string,
  ) {
    super(message);
    this.name = "ProbeFailure";
  }
}

/** Maps anything thrown during a probe to a code and message; unknown causes are protocol errors. */
export function mapProbeError(cause: unknown, stderrTail: string): ProbeFailure {
  if (cause instanceof ProbeFailure) return withStderr(cause, stderrTail);
  const text = cause instanceof Error ? cause.message : String(cause);
  return withStderr(new ProbeFailure("protocol-error", text), stderrTail);
}

function withStderr(failure: ProbeFailure, stderrTail: string): ProbeFailure {
  const tail = stderrTail.trim();
  if (tail === "" || failure.code === "start-failed") return failure;
  return new ProbeFailure(failure.code, `${failure.message} (stderr: ${tail})`);
}
