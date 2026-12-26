import { publishAfterCommit } from "@livespec/contracts/app";
import type {
  Clock,
  CloneProgress,
  DomainEvent,
  EventBus,
  IdGenerator,
  Logger,
  ProjectId,
  RepoRef,
} from "@livespec/contracts";
import { errorName } from "../error-name.ts";

export const PROGRESS_INTERVAL_MS = 250;

export type Schedule = (fn: () => void, ms: number) => () => void;

/** Default timer: a one-shot `setTimeout` with its cancel function. */
export const timeoutSchedule: Schedule = (fn, ms) => {
  const timer = setTimeout(fn, ms);
  return () => clearTimeout(timer);
};

export type ProgressThrottle = {
  push(progress: CloneProgress): void;
  /** Publishes a pending value and resolves once every publish has settled. */
  flush(): Promise<void>;
  /** Stops all further publishing; a late timer is a no-op. */
  close(): void;
};

/** At most one publish per 250 ms window; a newer value inside the window waits for its end. */
export function createProgressThrottle(options: {
  readonly schedule: Schedule;
  readonly publish: (progress: CloneProgress) => Promise<void>;
  /** Told of each publish that rejects; later values are still published. */
  readonly onError: (error: unknown) => void;
}): ProgressThrottle {
  let chain: Promise<void> = Promise.resolve();
  let pending: CloneProgress | undefined;
  let cancelTimer: (() => void) | undefined;
  let closed = false;

  const send = (progress: CloneProgress): void => {
    chain = chain.then(() => options.publish(progress)).catch(options.onError);
  };
  const openWindow = (): void => {
    cancelTimer = options.schedule(() => {
      cancelTimer = undefined;
      if (closed || pending === undefined) return;
      const next = pending;
      pending = undefined;
      send(next);
      openWindow();
    }, PROGRESS_INTERVAL_MS);
  };

  return {
    push(progress) {
      if (closed) return;
      if (cancelTimer !== undefined) {
        pending = progress;
        return;
      }
      send(progress);
      openWindow();
    },
    async flush() {
      if (!closed && pending !== undefined) {
        const next = pending;
        pending = undefined;
        send(next);
      }
      await chain;
    },
    close() {
      closed = true;
      pending = undefined;
      cancelTimer?.();
      cancelTimer = undefined;
    },
  };
}

export type CloneOutcome = "succeeded" | "failed" | "cancelled";

export type CloneEventsDeps = {
  readonly bus: EventBus;
  readonly clock: Clock;
  readonly ids: IdGenerator;
  readonly logger: Logger;
  readonly schedule: Schedule;
};

export type CloneEmitter = {
  onProgress(progress: CloneProgress): void;
  /** Flushes pending progress, then publishes `project.clone-finished`. */
  finish(outcome: CloneOutcome): Promise<void>;
  /** Drops pending progress and the armed timer; safe to call after `finish`. */
  close(): void;
};

/** Throttled `project.clone-progress` and the closing `project.clone-finished` of one clone. */
export function createCloneEmitter(
  deps: CloneEventsDeps,
  projectId: ProjectId,
  repo: RepoRef,
): CloneEmitter {
  const publish = (event: DomainEvent): Promise<void> =>
    publishAfterCommit(deps.bus, [event], deps.logger);
  const base = () => ({
    id: deps.ids.next("event"),
    occurredAt: deps.clock.now(),
    projectId,
  });
  const throttle = createProgressThrottle({
    schedule: deps.schedule,
    publish: ({ phase, percent }) =>
      publish({ ...base(), type: "project.clone-progress", payload: { repo, phase, percent } }),
    onError: (error) =>
      deps.logger.warn("clone progress event failed", { projectId, error: errorName(error) }),
  });
  return {
    onProgress: (progress) => throttle.push(progress),
    close: () => throttle.close(),
    async finish(outcome) {
      await throttle.flush();
      throttle.close();
      await publish({ ...base(), type: "project.clone-finished", payload: { repo, outcome } });
    },
  };
}
