import { ok, type Async, type ChangeId, type UnitId } from "@livespec/contracts";
import type { Attempt } from "../domain/attempt.ts";
import type { DispatchUnitCode } from "../domain/build.ts";
import {
  askParent,
  attempts,
  dispatchUnit,
  sendNote,
  submitReport,
  type Dispatched,
} from "./build-commands.ts";
import { attachBuildEvents } from "./build-events.ts";
import { buildStep, haltFailed } from "./build-steps.ts";
import type { FixLoopServiceDeps, LoopRuntime } from "./deps.ts";
import { createDriver, type Driver } from "./driver.ts";
import { createInFlight } from "./in-flight.ts";
import { createKeyedSerial } from "./keyed-serial.ts";
import { createListenerWork, type ListenerWork } from "./listener-work.ts";
import { resume } from "./resume.ts";

export type FixLoopService = {
  dispatchUnit(changeId: ChangeId, unitId: UnitId): Async<Dispatched, DispatchUnitCode>;
  submitReport(
    taskId: string,
    raw: unknown,
  ): Async<
    { round: number },
    "build-not-found" | "round-not-open" | "invalid-report" | "dirty-worktree"
  >;
  askParent(
    taskId: string,
    question: string,
  ): Async<void, "build-not-found" | "round-not-open" | "invalid-question">;
  sendNote(
    unitId: UnitId,
    text: string,
  ): Async<void, "build-not-found" | "round-not-open" | "invalid-note">;
  attempts(changeId: ChangeId): Promise<readonly Attempt[]>;
  /** Subscribes to what moves the builds; returns the unsubscribe. */
  attach(): () => void;
  /**
   * Records missed stops, lets the commands through and continues the builds once the session
   * pool has recovered. Never rejects; `dispose` ends it when the recovery never comes.
   */
  resume(): Promise<void>;
  /** Resolves when no turn or launch listener and no step is running. */
  idle(): Promise<void>;
  /** Aborts the running `Verify`, waits for the running steps and starts none afterwards. */
  dispose(): Promise<void>;
};

type Parts = {
  readonly rt: LoopRuntime;
  readonly driver: Driver;
  readonly listeners: ListenerWork;
};

function createParts(deps: FixLoopServiceDeps, signal: AbortSignal): Parts {
  const rt: LoopRuntime = {
    ...deps,
    signal,
    delivered: new Set(),
    finishes: createKeyedSerial(),
    notes: createInFlight(),
  };
  const driver = createDriver({
    step: (key) => buildStep(rt, key),
    failed: async (key) => {
      if (await haltFailed(rt, key)) driver.request(key);
    },
    timers: deps.timers,
    logger: deps.logger,
  });
  return { rt, driver, listeners: createListenerWork(deps.logger) };
}

async function idle(listeners: ListenerWork, driver: Driver): Promise<void> {
  do {
    await listeners.idle();
    await driver.idle();
  } while (listeners.busy());
}

/** Commands wait until `resume` has recorded the missed stops. */
export function createFixLoopService(deps: FixLoopServiceDeps): FixLoopService {
  const abort = new AbortController();
  const commands = Promise.withResolvers<void>();
  const disposed = Promise.withResolvers<void>();
  const { rt, driver, listeners } = createParts(deps, abort.signal);
  let resuming = Promise.resolve();
  const requested = async <T>(command: Promise<T>, key: (value: T) => string | undefined) => {
    const value = await command;
    const unitId = key(value);
    if (unitId !== undefined) driver.request(unitId);
    return value;
  };
  return {
    async dispatchUnit(changeId, unitId) {
      await commands.promise;
      return requested(dispatchUnit(rt, changeId, unitId), (r) => (r.ok ? unitId : undefined));
    },
    async submitReport(taskId, raw) {
      await commands.promise;
      const reported = await submitReport(rt, taskId, raw);
      if (!reported.ok) return reported;
      driver.request(reported.value.unitId);
      return ok({ round: reported.value.round });
    },
    async askParent(taskId, question) {
      await commands.promise;
      return askParent(rt, taskId, question);
    },
    async sendNote(unitId, text) {
      await commands.promise;
      try {
        return await sendNote(rt, unitId, text);
      } finally {
        driver.request(unitId);
      }
    },
    attempts: (changeId) => attempts(rt, changeId),
    attach: () =>
      attachBuildEvents(rt, {
        request: (key) => driver.request(key),
        follow: (work) => listeners.follow(work),
      }),
    resume() {
      resuming = resume(rt, { driver, open: commands.resolve, disposed: disposed.promise });
      return resuming;
    },
    idle: () => idle(listeners, driver),
    async dispose() {
      abort.abort();
      disposed.resolve();
      commands.resolve();
      const stopping = driver.dispose();
      await resuming;
      await listeners.idle();
      await stopping;
    },
  };
}
