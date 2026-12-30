import type { Clock, Logger, SessionId } from "@livespec/contracts";
import { errorName } from "../error-name.ts";
import { nextToServe, type SlotOrder, type Waiting } from "../domain/schedule.ts";

/** `waiting` keeps the request; anything else removes it. */
export type ServeOutcome = "served" | "waiting" | "dropped";

export type ScheduleServers = {
  wake(s: SessionId): Promise<ServeOutcome>;
  launch(s: SessionId): Promise<ServeOutcome>;
};

export type Scheduler = {
  requestWake(s: SessionId, warmUntil: Date | null): void;
  /** A session that already waits for its launch keeps its place. */
  requestLaunch(s: SessionId): void;
  cancel(s: SessionId): void;
  /** Serves what can be served, wakes first; calls arriving meanwhile coalesce into one more pass. */
  run(): Promise<void>;
  idle(): Promise<void>;
  clear(): void;
};

/** A request as kept; its order is read again at every pass, so it follows priority, pause and liveness. */
type Request = {
  readonly kind: "wake" | "launch";
  readonly sessionId: SessionId;
  readonly requestedAt: Date;
  readonly warmUntil?: Date;
};

export type SlotOrderOf = (s: SessionId, kind: Request["kind"]) => Promise<SlotOrder>;

const keyOf = (w: Request): string => `${w.kind}:${w.sessionId}`;

export function createScheduler(
  clock: Clock,
  log: Logger,
  servers: () => ScheduleServers,
  orderOf: SlotOrderOf,
): Scheduler {
  const waiting = new Map<string, Request>();
  let current: Promise<void> | undefined;
  const flags = { again: false };
  const takeAgain = (): boolean => {
    const was = flags.again;
    flags.again = false;
    return was;
  };

  /** A server that throws keeps its request waiting; the warning carries the error name only. */
  async function serve(w: Request): Promise<ServeOutcome> {
    try {
      return await servers()[w.kind](w.sessionId);
    } catch (error) {
      log.warn("scheduled request failed", {
        sessionId: w.sessionId,
        kind: w.kind,
        error: errorName(error),
      });
      return "waiting";
    }
  }

  /** One pass in service order; a request that has to wait is tried once, the rest go on. */
  async function pass(): Promise<boolean> {
    let served = false;
    const tried = new Set<string>();
    for (;;) {
      // Not cached across the loop: serving a request changes the order of the rest (a launched
      // main session makes its subject live), so every choice reads the rows again.
      const pending = [...waiting.values()].filter((w) => !tried.has(keyOf(w)));
      const ordered = await Promise.all(
        pending.map(async (w): Promise<Waiting> => {
          const order = await orderOf(w.sessionId, w.kind);
          return w.kind === "wake"
            ? { ...w, kind: "wake", order }
            : { kind: "launch", sessionId: w.sessionId, requestedAt: w.requestedAt, order };
        }),
      );
      const next = nextToServe(ordered, clock.now());
      if (next === undefined) return served;
      tried.add(keyOf(next));
      const outcome = await serve(next);
      if (outcome !== "waiting") {
        waiting.delete(keyOf(next));
        served = true;
      }
    }
  }

  /**
   * A pass that throws is retried once when `run` was asked for meanwhile, however often, so that no
   * such request is lost; otherwise the run is cleared and the error goes to the callers.
   */
  async function passOrRetry(): Promise<boolean> {
    try {
      return await pass();
    } catch (error) {
      if (!takeAgain()) {
        current = undefined;
        throw error;
      }
      log.warn("scheduler pass failed", { error: errorName(error) });
      return true;
    }
  }

  async function loop(): Promise<void> {
    for (;;) {
      takeAgain();
      const served = await passOrRetry();
      if (!served && !takeAgain()) {
        // Cleared in the same turn as the decision, so a later `run` starts a new loop.
        current = undefined;
        return;
      }
    }
  }

  return {
    requestWake(s, warmUntil) {
      const known = waiting.get(`wake:${s}`);
      const knownWarm = known?.kind === "wake" ? known.warmUntil : undefined;
      const later = [knownWarm, warmUntil ?? undefined]
        .filter((d) => d !== undefined)
        .toSorted((a, b) => b.getTime() - a.getTime())[0];
      waiting.set(`wake:${s}`, {
        kind: "wake",
        sessionId: s,
        requestedAt: known?.requestedAt ?? clock.now(),
        ...(later === undefined ? {} : { warmUntil: later }),
      });
    },
    requestLaunch(s) {
      const known = waiting.get(`launch:${s}`);
      const requestedAt = known?.requestedAt ?? clock.now();
      waiting.set(`launch:${s}`, { kind: "launch", sessionId: s, requestedAt });
    },
    cancel(s) {
      waiting.delete(`wake:${s}`);
      waiting.delete(`launch:${s}`);
    },
    run() {
      if (current !== undefined) {
        flags.again = true;
        return current;
      }
      const running = loop();
      current = running;
      return running;
    },
    async idle() {
      await current;
    },
    clear: () => waiting.clear(),
  };
}
