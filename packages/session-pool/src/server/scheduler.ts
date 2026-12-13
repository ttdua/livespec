import type { Clock, SessionId } from "@livespec/contracts";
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

export function createScheduler(clock: Clock, servers: () => ScheduleServers): Scheduler {
  const waiting = new Map<string, Waiting>();
  let current: Promise<void> | undefined;
  const flags = { again: false };
  const takeAgain = (): boolean => {
    const was = flags.again;
    flags.again = false;
    return was;
  };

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
      const outcome = await servers()[next.kind](next.sessionId);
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
      if (!served && !takeAgain()) return;
    }
  }

  return {
    requestWake(s, warmUntil) {
      waiting.set(`wake:${s}`, {
        kind: "wake",
        sessionId: s,
        requestedAt: clock.now(),
        ...(warmUntil === null ? {} : { warmUntil }),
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
      const running = loop().finally(() => {
        current = undefined;
      });
      current = running;
      return running;
    },
    async idle() {
      await current;
    },
    clear: () => waiting.clear(),
  };
}
