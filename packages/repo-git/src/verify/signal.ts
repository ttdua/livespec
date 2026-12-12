import type { Async, ProjectId, SessionId } from "@livespec/contracts";
import type { VerifyRun } from "./types.ts";

export type SignalInput = {
  readonly projectId: ProjectId;
  readonly sessionId: SessionId;
  readonly class: "signal";
  readonly text: string;
  readonly idempotencyKey: string;
};

/** The `enqueue` of `InputQueue`; a result that is not ok counts as a failure. */
export interface SignalSink {
  enqueue(raw: SignalInput): Async<unknown, string>;
}

export const signalKey = (run: Pick<VerifyRun, "id">): string => `verify:${run.id}`;

/** One summary line, then the redacted tail in a fenced block. */
export function signalText(run: VerifyRun): string {
  const detail =
    run.outcome === "cannot-run" ? (run.reason ?? "unknown") : `exit ${run.exitCode ?? "none"}`;
  const head = `Verify ${run.id} ${run.outcome ?? "unknown"} (${
    run.outcome === "red" && typeof run.signal === "string" && run.signal !== ""
      ? `${detail}, signal ${run.signal}`
      : detail
  }) in ${run.durationMs ?? 0} ms`;
  return `${head}\n\`\`\`\n${run.outputTail}\n\`\`\``;
}
