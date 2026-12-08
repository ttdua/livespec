import { domainError, err, ok, type VerifyRunId } from "@livespec/contracts";
import { createSerialQueue } from "../workspace/serial.ts";
import { createContext, type RunnerContext } from "./context.ts";
import { finishRun } from "./finish.ts";
import { cleanupBase } from "./execute.ts";
import { startRun } from "./start.ts";
import type { VerifyRun, VerifyRunner, VerifyRunnerDeps } from "./types.ts";

const notFound = (id: VerifyRunId) => err(domainError("not-found", `verify run ${id} not found`));

/** Closes one interrupted run as `cannot-run`/`cancelled`; true when it was closed. */
async function recoverOne(ctx: RunnerContext, run: VerifyRun): Promise<boolean> {
  try {
    const result = {
      outcome: "cannot-run" as const,
      reason: "cancelled" as const,
      durationMs: 0,
      outputTail: "",
      finishedAt: ctx.deps.clock.now(),
    };
    return (await finishRun(ctx, run, result)).applied;
  } catch {
    ctx.deps.logger.error("verify run not recovered", { runId: run.id });
    return false;
  } finally {
    await cleanupBase(ctx, run);
  }
}

export function createVerifyRunner(deps: VerifyRunnerDeps): VerifyRunner {
  const ctx = createContext(deps);
  const queue = createSerialQueue();
  return {
    start: (req) => startRun(ctx, queue, req),

    async wait(id) {
      const pending = ctx.inflight.get(id)?.done ?? ctx.settling.get(id);
      if (pending !== undefined) return ok(await pending);
      const run = await ctx.repo.get(id);
      return run === undefined ? notFound(id) : ok(run);
    },

    async cancel(id) {
      const flight = ctx.inflight.get(id);
      if (flight !== undefined) {
        flight.controller.abort();
        return ok(undefined);
      }
      return (await ctx.repo.get(id)) === undefined
        ? notFound(id)
        : err(domainError("not-running", `verify run ${id} is not running`));
    },

    async get(id) {
      const run = await ctx.repo.get(id);
      return run === undefined ? notFound(id) : ok(run);
    },

    list: (q) => ctx.repo.listByChange(q.changeId),

    async recover() {
      let closed = 0;
      for (const run of await ctx.repo.listRunning()) {
        if (ctx.inflight.has(run.id)) continue;
        if (await recoverOne(ctx, run)) closed++;
      }
      return closed;
    },
  };
}
