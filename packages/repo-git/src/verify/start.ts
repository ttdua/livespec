import { publishAfterCommit, traced } from "@livespec/contracts/app";
import {
  domainError,
  err,
  ok,
  type Async,
  type DomainEvent,
  type VerifyRunId,
} from "@livespec/contracts";
import { transact } from "@livespec/store";
import {
  redactAll,
  secretsOf,
  verifyEvent,
  type InflightRun,
  type RunnerContext,
} from "./context.ts";
import { executeRun } from "./execute.ts";
import { logFinished, notify } from "./finish.ts";
import { createRunRepository } from "./run-repository.ts";
import { targetDirectory, validateRequest, type ValidRequest } from "./targets.ts";
import type { VerifyDb, VerifyRun, VerifyRunRequest } from "./types.ts";

type StartError = "invalid-request" | "busy" | "stopped";

const busy = (runId: VerifyRunId) =>
  err(domainError("busy", "a run is already in flight", { runId }));

const memoKey = (req: ValidRequest, baseSha: string, command: string): string =>
  JSON.stringify([req.projectId, req.changeId, req.unitId ?? null, baseSha, command]);

function findBusy(ctx: RunnerContext, key: string): VerifyRunId | undefined {
  for (const [id, flight] of ctx.inflight) if (flight.busyKey === key) return id;
  return undefined;
}

function newRun(ctx: RunnerContext, req: ValidRequest, baseSha: string | undefined): VerifyRun {
  return {
    id: ctx.deps.ids.next("verify-run"),
    projectId: req.projectId,
    changeId: req.changeId,
    ...(req.unitId === undefined ? {} : { unitId: req.unitId }),
    ...(req.sessionId === undefined ? {} : { sessionId: req.sessionId }),
    targetKind: req.target.kind,
    target: req.target,
    ...(baseSha === undefined ? {} : { baseSha }),
    command: redactAll(req.command, secretsOf(ctx, req.secrets)),
    timeoutMs: req.timeoutMs,
    state: "running",
    outputTail: "",
    startedAt: ctx.deps.clock.now(),
  };
}

function startedEvent(ctx: RunnerContext, run: VerifyRun): DomainEvent {
  return verifyEvent(ctx, "verify.started", run.projectId, {
    runId: run.id,
    changeId: run.changeId,
    ...(run.unitId === undefined ? {} : { unitId: run.unitId }),
  });
}

/** Stores the run as `running` with `verify.started`, publishes, then returns it. */
async function insertStarted(
  ctx: RunnerContext,
  run: VerifyRun,
  finishNow: boolean,
): Promise<void> {
  const committed = await transact<VerifyDb, DomainEvent, void>(
    ctx.deps.db,
    ctx.deps.clock,
    async (uow) => {
      const repo = createRunRepository(uow.trx);
      await repo.insert(run);
      uow.recordEvent(startedEvent(ctx, run));
      if (!finishNow) return;
      await repo.finish(run.id, {
        outcome: "cannot-run",
        reason: "spawn-error",
        durationMs: 0,
        outputTail: "",
        finishedAt: ctx.deps.clock.now(),
      });
      uow.recordEvent(
        verifyEvent(ctx, "verify.finished", run.projectId, {
          runId: run.id,
          changeId: run.changeId,
          ...(run.unitId === undefined ? {} : { unitId: run.unitId }),
          outcome: "cannot-run",
        }),
      );
    },
  );
  await publishAfterCommit(ctx.deps.bus, committed.events, ctx.deps.logger);
}

/** Resolves the base sha; `undefined` when the revision cannot be resolved. */
async function resolveBase(ctx: RunnerContext, req: ValidRequest): Promise<string | undefined> {
  if (req.target.kind !== "base") return undefined;
  const resolved = await ctx.deps.workspace.resolveCommit(req.target.ref, req.target.base);
  return resolved.ok ? resolved.value : undefined;
}

async function startUnresolvedBase(ctx: RunnerContext, req: ValidRequest): Promise<VerifyRun> {
  const run = newRun(ctx, req, undefined);
  await insertStarted(ctx, run, true);
  const finished = (await ctx.repo.get(run.id)) ?? run;
  logFinished(ctx, finished);
  await notify(ctx, finished);
  return finished;
}

function launch(ctx: RunnerContext, run: VerifyRun, req: VerifyRunRequest, busyKey: string): void {
  const controller = new AbortController();
  // A stop that began while this start was pending: finish as cancelled without running.
  if (ctx.stopped) controller.abort();
  const flight: InflightRun = {
    controller,
    busyKey,
    done: Promise.resolve(run),
  };
  ctx.inflight.set(run.id, flight);
  const release = (): void => void ctx.inflight.delete(run.id);
  const done = executeRun(ctx, run, req, controller, release);
  ctx.settling.set(run.id, done);
  flight.done = done;
  void done
    .catch(() => ctx.deps.logger.error("verify run failed unexpectedly", { runId: run.id }))
    .finally(() => {
      release();
      ctx.settling.delete(run.id);
    });
}

async function startValid(ctx: RunnerContext, req: ValidRequest): Async<VerifyRun, StartError> {
  const isBase = req.target.kind === "base";
  const baseSha = await resolveBase(ctx, req);
  if (isBase && baseSha === undefined) return ok(await startUnresolvedBase(ctx, req));
  let busyKey: string;
  if (baseSha === undefined) {
    busyKey = targetDirectory(req.target);
  } else {
    const command = redactAll(req.command, secretsOf(ctx, req.secrets));
    busyKey = memoKey(req, baseSha, command);
    const memo = await ctx.repo.findMemo(req.projectId, req.changeId, req.unitId, baseSha, command);
    if (memo !== undefined && !ctx.inflight.has(memo.id)) return ok(memo);
  }
  const other = findBusy(ctx, busyKey);
  if (other !== undefined) return busy(other);
  const run = newRun(ctx, req, baseSha);
  await insertStarted(ctx, run, false);
  launch(ctx, run, req, busyKey);
  return ok(run);
}

/** Validates, then starts inside the project's serial queue. */
export function startRun(
  ctx: RunnerContext,
  queue: { run<T>(key: string, fn: () => Promise<T>): Promise<T> },
  raw: VerifyRunRequest,
): Async<VerifyRun, StartError> {
  return traced(ctx.deps.tracer, "verify.start", { targetKind: raw.target.kind }, async (span) => {
    const valid = validateRequest(raw);
    if (!valid.ok) return valid;
    // Refuse at once after stop; starts already queued are re-checked inside the queue.
    if (ctx.stopped) return err(domainError("stopped", "the verify runner is stopped"));
    const result = await queue.run(valid.value.projectId, () => {
      if (ctx.stopped) {
        return Promise.resolve(err(domainError("stopped", "the verify runner is stopped")));
      }
      const pending = startValid(ctx, valid.value);
      const tracked = pending
        .catch(() => undefined)
        .finally(() => {
          ctx.starting.delete(tracked);
        });
      ctx.starting.add(tracked);
      return pending;
    });
    if (result.ok) span.setAttribute("runId", result.value.id);
    return result;
  });
}
