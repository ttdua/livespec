import type { CheckFailureCode } from "../../domain/values.ts";

const STDERR_MESSAGE_LIMIT = 1024;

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
  const tail = sanitize(stderrTail).slice(-STDERR_MESSAGE_LIMIT);
  if (tail === "" || failure.code === "start-failed") return failure;
  return new ProbeFailure(failure.code, `${failure.message} (stderr: ${tail})`);
}

/** Drops ANSI escape sequences and control characters (keeps tab and newline). */
function sanitize(text: string): string {
  const withoutAnsi = text.replace(
    new RegExp(String.fromCharCode(27) + "\\[[0-9;]*[A-Za-z]", "g"),
    "",
  );
  return Array.from(withoutAnsi)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code === 9 || code === 10 || (code >= 32 && code !== 127);
    })
    .join("")
    .trim();
}
