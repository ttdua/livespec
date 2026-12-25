import { redactAndTail, type VerifyOutcome } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";
import { errorName } from "../error-name.ts";
import { errnoCode } from "../git-cli/fs-errors.ts";
import { verifyBasePath } from "../workspace/names.ts";
import { changePath } from "../workspace/names.ts";
import { DEPENDENCY_FOLDERS } from "./dependency-links.ts";
import {
  secretsOf,
  verifyEvent,
  DEFAULT_OUTPUT_INTERVAL_MS,
  type RunnerContext,
} from "./context.ts";
import { finishRun, logFinished, notify, toRunResult } from "./finish.ts";
import { targetDirectory } from "./targets.ts";
import { createOutputThrottle } from "./throttle.ts";
import type { VerifyRun, VerifyRunRequest } from "./types.ts";

type Prepared = { readonly cwd: string } | { readonly failed: VerifyOutcome };

const cannotRun = (reason: "spawn-error" | "cancelled"): VerifyOutcome => ({
  kind: "cannot-run",
  reason,
  durationMs: 0,
  outputTail: "",
});

/** Opens the temporary base worktree and links dependencies; setup failures cannot run. */
export async function prepareBase(
  ctx: RunnerContext,
  run: VerifyRun,
  signal: AbortSignal,
): Promise<Prepared> {
  const { workspace, linker, logger } = ctx.deps;
  if (run.target.kind !== "base" || run.baseSha === undefined) {
    return { failed: cannotRun("spawn-error") };
  }
  const ref = run.target.ref;
  const opened = await workspace.openVerifyBase(ref, { id: run.id, sha: run.baseSha });
  if (!opened.ok) {
    logger.warn("verify base worktree not opened", { runId: run.id, code: opened.error.code });
    return { failed: cannotRun("spawn-error") };
  }
  if (signal.aborted) return { failed: cannotRun("cancelled") };
  try {
    await linker.link(changePath(ref), verifyBasePath(ref, run.id), DEPENDENCY_FOLDERS);
  } catch (error) {
    logger.warn("verify dependencies not linked", { runId: run.id, code: errnoCode(error) });
    return { failed: cannotRun("spawn-error") };
  }
  return { cwd: opened.value.path };
}

/** Removes the temporary base worktree; failure is logged and keeps the run. */
export async function cleanupBase(ctx: RunnerContext, run: VerifyRun): Promise<void> {
  if (run.target.kind !== "base" || run.baseSha === undefined) return;
  try {
    const removed = await ctx.deps.workspace.removeVerifyBase(run.target.ref, { id: run.id });
    if (!removed.ok) {
      ctx.deps.logger.error("verify base cleanup failed", {
        runId: run.id,
        code: removed.error.code,
      });
    }
  } catch {
    ctx.deps.logger.error("verify base cleanup failed", { runId: run.id });
  }
}

function outputThrottle(ctx: RunnerContext, run: VerifyRun) {
  const { deps } = ctx;
  return createOutputThrottle({
    intervalMs: deps.outputIntervalMs ?? DEFAULT_OUTPUT_INTERVAL_MS,
    schedule:
      deps.schedule ??
      ((fn, ms) => {
        const timer = setTimeout(fn, ms);
        return () => clearTimeout(timer);
      }),
    publish: (tail) =>
      publishAfterCommit(
        deps.bus,
        [
          verifyEvent(ctx, "verify.output", run.projectId, {
            runId: run.id,
            changeId: run.changeId,
            tail,
          }),
        ],
        deps.logger,
      ),
    onError: (error) =>
      deps.logger.warn("verify output event failed", { runId: run.id, error: errorName(error) }),
  });
}

async function runCommand(
  ctx: RunnerContext,
  run: VerifyRun,
  req: VerifyRunRequest,
  signal: AbortSignal,
  secrets: readonly string[],
): Promise<VerifyOutcome> {
  if (signal.aborted) return cannotRun("cancelled");
  const throttle = outputThrottle(ctx, run);
  try {
    let cwd: string;
    if (run.target.kind === "base") {
      const prepared = await prepareBase(ctx, run, signal);
      if ("failed" in prepared) return prepared.failed;
      cwd = prepared.cwd;
    } else {
      cwd = targetDirectory(run.target);
    }
    const outcome = await ctx.deps.verify.run({
      command: req.command,
      cwd,
      timeoutMs: req.timeoutMs,
      secrets,
      signal,
      onOutput: (tail) => throttle.push(redactAndTail(tail, secrets)),
    });
    await throttle.flush();
    return outcome;
  } finally {
    await throttle.flush();
    throttle.close();
  }
}

/** Background job of one run; never rejects. `onStored` fires once the result is stored. */
export function executeRun(
  ctx: RunnerContext,
  run: VerifyRun,
  req: VerifyRunRequest,
  controller: AbortController,
  onStored: () => void,
): Promise<VerifyRun> {
  return ctx.deps.tracer.span(
    "verify.run",
    async (span) => {
      const secrets = secretsOf(ctx, req.secrets);
      let finished = run;
      try {
        let outcome: VerifyOutcome;
        try {
          outcome = await runCommand(ctx, run, req, controller.signal, secrets);
        } catch {
          ctx.deps.logger.error("verify run failed unexpectedly", { runId: run.id });
          outcome = cannotRun("spawn-error");
        }
        try {
          const result = toRunResult(outcome, secrets, ctx.deps.clock.now());
          const stored = await finishRun(ctx, run, result);
          finished = stored.run;
          onStored();
          span.setAttribute("outcome", outcome.kind);
          if (stored.applied) {
            logFinished(ctx, finished);
            await notify(ctx, finished);
          }
        } catch {
          ctx.deps.logger.error("verify run not stored", { runId: run.id });
        }
      } finally {
        await cleanupBase(ctx, run);
      }
      return finished;
    },
    { runId: run.id, targetKind: run.targetKind },
  );
}
