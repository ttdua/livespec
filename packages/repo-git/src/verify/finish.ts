import { redactAndTail, type DomainEvent } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { transact } from "@livespec/store";
import { verifyEvent, type RunnerContext } from "./context.ts";
import { createRunRepository, type RunResult } from "./run-repository.ts";
import { signalKey, signalText } from "./signal.ts";
import type { VerifyDb, VerifyRun } from "./types.ts";

/** Stores the result and records `verify.finished` in one transaction; publishes after commit. */
export async function finishRun(
  ctx: RunnerContext,
  run: VerifyRun,
  result: RunResult,
): Promise<{ readonly run: VerifyRun; readonly applied: boolean }> {
  const { deps } = ctx;
  const committed = await transact<VerifyDb, DomainEvent, boolean>(
    deps.db,
    deps.clock,
    async (uow) => {
      const changed = await createRunRepository(uow.trx).finish(run.id, result);
      if (changed) {
        uow.recordEvent(
          verifyEvent(ctx, "verify.finished", run.projectId, {
            runId: run.id,
            changeId: run.changeId,
            ...(run.unitId === undefined ? {} : { unitId: run.unitId }),
            outcome: result.outcome,
          }),
        );
      }
      return changed;
    },
  );
  await publishAfterCommit(deps.bus, committed.events, deps.logger);
  return { run: (await ctx.repo.get(run.id)) ?? run, applied: committed.value };
}

/** Maps a run result into the stored shape, redacting the tail once more. */
export function toRunResult(
  outcome: {
    kind: "green" | "red" | "cannot-run";
    exitCode?: number | null;
    signal?: string | null;
    reason?: RunResult["reason"];
    durationMs: number;
    outputTail: string;
  },
  secrets: readonly string[],
  finishedAt: Date,
): RunResult {
  return {
    outcome: outcome.kind,
    ...(outcome.exitCode === undefined ? {} : { exitCode: outcome.exitCode }),
    ...(outcome.signal === undefined ? {} : { signal: outcome.signal }),
    ...(outcome.reason === undefined ? {} : { reason: outcome.reason }),
    durationMs: outcome.durationMs,
    outputTail: redactAndTail(outcome.outputTail, secrets),
    finishedAt,
  };
}

/** Logs a finished run: warn when it could not run, info otherwise. Never the tail or command. */
export function logFinished(ctx: RunnerContext, run: VerifyRun): void {
  const fields = {
    runId: run.id,
    outcome: run.outcome,
    ...(run.outcome === "cannot-run" ? { reason: run.reason } : { exitCode: run.exitCode }),
    durationMs: run.durationMs,
  };
  if (run.outcome === "cannot-run") ctx.deps.logger.warn("verify run could not run", fields);
  else ctx.deps.logger.info("verify run finished", fields);
}

/** Enqueues the `signal` Input; a failure is logged and never changes the run. */
export async function notify(ctx: RunnerContext, run: VerifyRun): Promise<void> {
  const { signals, logger } = ctx.deps;
  if (signals === undefined || run.sessionId === undefined) return;
  try {
    const result = await signals.enqueue({
      projectId: run.projectId,
      sessionId: run.sessionId,
      class: "signal",
      text: signalText(run),
      idempotencyKey: signalKey(run),
    });
    if (!result.ok) {
      logger.error("verify signal enqueue refused", { runId: run.id, code: result.error.code });
    }
  } catch {
    logger.error("verify signal enqueue failed", { runId: run.id });
  }
}
