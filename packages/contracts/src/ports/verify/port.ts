export type VerifyRequest = {
  readonly command: string;
  readonly cwd: string;
  readonly timeoutMs: number;
  readonly secrets: readonly string[];
  readonly signal?: AbortSignal;
  /** Receives the redacted output tail (at most `OUTPUT_TAIL_BYTES`) while the command runs. */
  readonly onOutput?: (tail: string) => void;
};

export type VerifyOutcome = (
  | { kind: "green"; exitCode: 0 }
  | { kind: "red"; exitCode: number | null; signal: string | null }
  | {
      kind: "cannot-run";
      reason: "not-found" | "timeout" | "cancelled" | "no-directory" | "spawn-error";
    }
) & { durationMs: number; outputTail: string };

/** Runs a shell command line; never rejects. Fake: `ScriptedVerify`. */
export interface VerifyPort {
  run(req: VerifyRequest): Promise<VerifyOutcome>;
}

export const OUTPUT_TAIL_BYTES = 8192;

export function redactAndTail(
  output: string,
  secrets: readonly string[],
  maxBytes: number = OUTPUT_TAIL_BYTES,
): string {
  const redacted = [...secrets]
    .filter((secret) => secret.length > 0)
    .sort((a, b) => b.length - a.length)
    .reduce((text, secret) => text.split(secret).join("[redacted]"), output);
  const encoded = new TextEncoder().encode(redacted);
  if (encoded.length <= maxBytes) return redacted;
  let start = encoded.length - maxBytes;
  while (start < encoded.length && ((encoded[start] ?? 0) & 0b11000000) === 0b10000000) start++;
  return new TextDecoder().decode(encoded.slice(start));
}
