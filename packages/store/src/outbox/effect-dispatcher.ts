import type { Tracer } from "@livespec/contracts";
import type { Kysely } from "kysely";
import type { Clock } from "../clock";
import { DEFAULT_BACKOFF, type BackoffPolicy } from "./backoff";
import { defaultScheduler, DispatchLoop, type Scheduler } from "./dispatch-loop";
import { earliestPendingDueAt } from "./effect-queue";
import { createEffectRunner, type EffectHandler, type FailedEffect } from "./effect-runner";
import type { OutboxTables } from "./schema";

/** Wiring for an effect dispatcher; `handlers` maps an effect `kind` to its handler. */
export interface EffectDispatcherOptions {
  db: Kysely<OutboxTables>;
  handlers: Readonly<Record<string, EffectHandler>>;
  clock: Clock;
  /** Called once when an effect reaches `failed`. */
  onFailed: (effect: FailedEffect) => void;
  /** Receives infrastructure errors (e.g. database failures) from runs; handler failures never reach it. */
  onError: (error: unknown) => void;
  backoff?: BackoffPolicy;
  scheduler?: Scheduler;
  /** Wraps each handler attempt in an `outbox.effect` span when set. */
  tracer?: Tracer;
}

/** Runs stored effects in order, with retries, recovery and a timer-driven loop. */
export interface EffectDispatcher {
  recover(): Promise<number>;
  /** Returns the number of attempts made, successful or failed. */
  runDue(): Promise<number>;
  retryFailed(id: number): Promise<boolean>;
  /** Recovers interrupted effects, then runs; rejects if recovery fails. */
  start(): Promise<void>;
  /** Resolves when the triggered (or coalesced) run finishes; never rejects; no-op when stopped. */
  wake(): Promise<void>;
  /** Stops scheduling and waits for the in-flight run. */
  stop(): Promise<void>;
}

/** Creates a dispatcher; call `start()` to run it and `wake()` after commits that enqueued effects. */
export function createEffectDispatcher(options: EffectDispatcherOptions): EffectDispatcher {
  const { db, handlers, clock, onFailed, onError } = options;
  const runner = createEffectRunner({
    db,
    handlers,
    clock,
    onFailed,
    backoff: options.backoff ?? DEFAULT_BACKOFF,
    ...(options.tracer === undefined ? {} : { tracer: options.tracer }),
  });
  const loop = new DispatchLoop({
    recover: () => runner.recover(),
    runDue: () => runner.runDue(),
    nextDueAt: () => earliestPendingDueAt(db),
    clock,
    scheduler: options.scheduler ?? defaultScheduler,
    onError,
  });
  return {
    ...runner,
    start: () => loop.start(),
    wake: () => loop.wake(),
    stop: () => loop.stop(),
  };
}
