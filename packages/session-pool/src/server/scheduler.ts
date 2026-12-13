import type { Clock, Logger, SessionId } from "@livespec/contracts";
import { nextToServe, type LaunchOrder, type Waiting } from "../domain/schedule.ts";

/** `waiting` keeps the request; anything else removes it. */
export type ServeOutcome = "served" | "waiting" | "dropped";

export type ScheduleServers = {
  wake(s: SessionId): Promise<ServeOutcome>;
  launch(s: SessionId): Promise<ServeOutcome>;
};

export type Scheduler = {
  requestWake(s: SessionId, warmUntil: Date | null): void;
  requestLaunch(s: SessionId, order: LaunchOrder): void;
  cancel(s: SessionId): void;
  /** Serves what can be served, wakes first; calls arriving meanwhile coalesce into one more pass. */
  run(): Promise<void>;
  idle(): Promise<void>;
  clear(): void;
};

const keyOf = (w: Waiting): string => `${w.kind}:${w.sessionId}`;

export function createScheduler(
  clock: Clock,
  log: Logger,
  servers: () => ScheduleServers,
): Scheduler {
  const waiting = new Map<string, Waiting>();
  let current: Promise<void> | undefined;
  const flags = { again: false };
  const takeAgain = (): boolean => {
    const was = flags.again;
    flags.again = false;
    return was;
  };

  /** A server that throws drops its request; the code-only warning keeps the pass going. */
  async function serve(w: Waiting): Promise<ServeOutcome> {
    try {
      return await servers()[w.kind](w.sessionId);
    } catch {
      log.warn("scheduled request failed", { sessionId: w.sessionId, kind: w.kind });
      return "dropped";
    }
  }

  /** One pass in service order; a request that has to wait is tried once, the rest go on. */
  async function pass(): Promise<boolean> {
    let served = false;
    const tried = new Set<string>();
    for (;;) {
      const next = nextToServe(
        [...waiting.values()].filter((w) => !tried.has(keyOf(w))),
        clock.now(),
      );
      if (next === undefined) return served;
      tried.add(keyOf(next));
      const outcome = await serve(next);
      if (outcome !== "waiting") {
        waiting.delete(keyOf(next));
        served = true;
      }
    }
  }

  async function loop(): Promise<void> {
    for (;;) {
      takeAgain();
      const served = await pass();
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
    requestLaunch(s, order) {
      waiting.set(`launch:${s}`, { kind: "launch", sessionId: s, requestedAt: clock.now(), order });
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
