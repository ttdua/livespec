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
import { attachBuildEvents, type LoopSignals } from "./build-events.ts";
import {
  dispatchReviewer,
  type DispatchedReviewer,
  type ReviewerAsked,
} from "./dispatch-reviewer.ts";
import {
  dispatchVerifier,
  type DispatchedVerifier,
  type VerifierAsked,
} from "./dispatch-verifier.ts";
import { buildStep, haltFailed } from "./build-steps.ts";
import { createCommandGate } from "./command-gate.ts";
import type { FixLoopServiceDeps, LoopRuntime } from "./deps.ts";
import { createDriver, type Driver } from "./driver.ts";
import { createInFlight } from "./in-flight.ts";
import { createKeyedSerial } from "./keyed-serial.ts";
import { createListenerWork, type ListenerWork } from "./listener-work.ts";
import { resume } from "./resume.ts";
import { attachReviewEvents } from "./review-events.ts";
import { cancelFailedReview, reviewStep } from "./review-steps.ts";
import { attachSessionListeners } from "./session-listeners.ts";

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
  /** A refusal to open the round is returned as the reviews service gave it. */
  dispatchReviewer(r: ReviewerAsked): Async<DispatchedReviewer, string>;
  dispatchVerifier(r: VerifierAsked): Async<DispatchedVerifier, string>;
  attempts(changeId: ChangeId): Promise<readonly Attempt[]>;
  /** Subscribes to what moves the builds and reviews; returns the unsubscribe. */
  attach(): () => void;
  /**
   * Records missed stops, cancels half-opened reviews, lets the commands through and continues
   * the builds and reviews once the session pool has recovered. Never rejects; `dispose` ends it when the recovery never comes.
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
  readonly reviews: Driver;
  readonly listeners: ListenerWork;
};

function createParts(deps: FixLoopServiceDeps, signal: AbortSignal): Parts {
  const rt: LoopRuntime = {
    ...deps,
    signal,
    delivered: new Set(),
    finishes: createKeyedSerial(),
    notes: createInFlight(),
    opening: createInFlight(),
  };
  const driver = createDriver({
    step: (key) => buildStep(rt, key),
    failed: async (key) => {
      if (await haltFailed(rt, key)) driver.runNow(key);
      else driver.retryLater(key);
    },
    timers: deps.timers,
    logger: deps.logger,
  });
  const reviews = createDriver({
    step: (key) => reviewStep(rt, key),
    failed: async (key) => {
      if (await cancelFailedReview(rt, key)) reviews.runNow(key);
      else reviews.retryLater(key);
    },
    timers: deps.timers,
    logger: deps.logger,
  });
  return { rt, driver, reviews, listeners: createListenerWork(deps) };
}

const signalsOf = (driver: Driver, listeners: ListenerWork): LoopSignals => ({
  request: (key) => driver.request(key),
  runNow: (key) => driver.runNow(key),
  follow: (work) => listeners.follow(work),
});

function attach({ rt, driver, reviews, listeners }: Parts): () => void {
  const builds = signalsOf(driver, listeners);
  const dispatches = signalsOf(reviews, listeners);
  const stops = [
    attachBuildEvents(rt, builds),
    attachReviewEvents(rt, dispatches),
    attachSessionListeners(rt, { builds, reviews: dispatches }),
  ];
  return () => {
    for (const stop of stops) stop();
  };
}

async function idle({ listeners, driver, reviews }: Parts): Promise<void> {
  do {
    await listeners.idle();
    await driver.idle();
    await reviews.idle();
  } while (listeners.busy());
}

/**
 * Commands wait until `resume` has recorded the missed stops; after `dispose` they reject without
 * touching the store.
 */
export function createFixLoopService(deps: FixLoopServiceDeps): FixLoopService {
  const abort = new AbortController();
  const commands = createCommandGate(abort.signal);
  const disposed = Promise.withResolvers<void>();
  const parts = createParts(deps, abort.signal);
  const { rt, driver, reviews, listeners } = parts;
  const settle = (sessionId: string) => reviews.request(sessionId);
  let resuming = Promise.resolve();
  return {
    async dispatchUnit(changeId, unitId) {
      await commands.pass();
      const dispatched = await dispatchUnit(rt, changeId, unitId);
      if (dispatched.ok) driver.runNow(unitId);
      return dispatched;
    },
    async submitReport(taskId, raw) {
      await commands.pass();
      const reported = await submitReport(rt, taskId, raw);
      if (!reported.ok) return reported;
      driver.request(reported.value.unitId);
      return ok({ round: reported.value.round });
    },
    async askParent(taskId, question) {
      await commands.pass();
      return askParent(rt, taskId, question);
    },
    async sendNote(unitId, text) {
      await commands.pass();
      try {
        return await sendNote(rt, unitId, text);
      } finally {
        driver.request(unitId);
      }
    },
    async dispatchReviewer(asked) {
      await commands.pass();
      return dispatchReviewer(rt, asked, settle);
    },
    async dispatchVerifier(asked) {
      await commands.pass();
      return dispatchVerifier(rt, asked, settle);
    },
    attempts: (changeId) => attempts(rt, changeId),
    attach: () => attach(parts),
    resume() {
      const open = () => commands.open();
      resuming = resume(rt, { driver, reviews, open, disposed: disposed.promise });
      return resuming;
    },
    idle: () => idle(parts),
    async dispose() {
      abort.abort();
      disposed.resolve();
      const stopping = Promise.all([driver.dispose(), reviews.dispose()]);
      await resuming;
      await listeners.dispose();
      await stopping;
    },
  };
}
