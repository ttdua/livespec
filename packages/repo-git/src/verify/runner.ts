import { publishAfterCommit } from "@livespec/contracts/app";
import { domainError, err, ok, type DomainEvent, type VerifyRunId } from "@livespec/contracts";
import { transact } from "@livespec/store";
import { createSerialQueue } from "../workspace/serial.ts";
import { createContext, verifyEvent, type RunnerContext } from "./context.ts";
import { cleanupBase } from "./execute.ts";
import { startRun } from "./start.ts";
import { createRunRepository } from "./run-repository.ts";
import type { VerifyDb, VerifyRun, VerifyRunner, VerifyRunnerDeps } from "./types.ts";

const notFound = (id: VerifyRunId) => err(domainError("not-found", `verify run ${id} not found`));

/** Closes one interrupted run as `cannot-run`/`cancelled`; true when it was closed. */
async function recoverOne(ctx: RunnerContext, run: VerifyRun): Promise<boolean> {
  const { deps } = ctx;
  const committed = await transact<VerifyDb, DomainEvent, boolean>(
    deps.db,
    deps.clock,
    async (uow) => {
      const changed = await createRunRepository(uow.trx).finish(run.id, {
        outcome: "cannot-run",
        reason: "cancelled",
        durationMs: 0,
        outputTail: "",
        finishedAt: deps.clock.now(),
      });
      if (changed) {
        uow.recordEvent(
          verifyEvent(ctx, "verify.finished", run.projectId, {
            runId: run.id,
            changeId: run.changeId,
            ...(run.unitId === undefined ? {} : { unitId: run.unitId }),
            outcome: "cannot-run",
          }),
        );
      }
      return changed;
    },
  );
  await publishAfterCommit(deps.bus, committed.events, deps.logger);
  await cleanupBase(ctx, run);
  return committed.value;
}

export function createVerifyRunner(deps: VerifyRunnerDeps): VerifyRunner {
  const ctx = createContext(deps);
  const queue = createSerialQueue();
  return {
    start: (req) => startRun(ctx, queue, req),

    async wait(id) {
      const flight = ctx.inflight.get(id);
      if (flight !== undefined) return ok(await flight.done);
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
