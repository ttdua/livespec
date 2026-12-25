import type { AppEventPayloads, EventBus } from "@livespec/contracts";
import { liveValue } from "#lib/server/live/live-value.ts";
import { watchAppEvents } from "#lib/server/live/watch-events.ts";

export type PoolScope = AppEventPayloads["pools.changed"]["scope"];

export type PoolsStamps = {
  /** `<epoch>.<count>`: the count of `pools.changed` of the side since this instance started. */
  stamp(scope: PoolScope): string;
  dispose(): void;
};

/**
 * One counter per side of the pools, bumped by `pools.changed`. The views and the live token both
 * read it. Create it before any stream subscribes: bus delivery follows subscription order. The
 * epoch (one per process) keeps a restarted counter from colliding with a stamp a client holds.
 */
export function createPoolsStamps(bus: EventBus, epoch: string): PoolsStamps {
  const counts: Record<PoolScope, number> = { worker: 0, orchestrator: 0 };
  const off = bus.subscribe("pools.changed", (e) => {
    counts[e.payload.scope] += 1;
  });
  return {
    stamp: (scope) => `${epoch}.${counts[scope]}`,
    dispose: off,
  };
}

export type PoolsVersions = Readonly<Record<PoolScope, string>>;

/**
 * The stamps of both sides now and after each `pools.changed` that moves one. `stamps` must have
 * been created before this subscribes, so it has counted an event when the stream reads it.
 */
export function poolsVersions(
  stamps: Pick<PoolsStamps, "stamp">,
  bus: EventBus,
  abort: AbortSignal,
): AsyncGenerator<PoolsVersions> {
  return liveValue(
    async () => ({ worker: stamps.stamp("worker"), orchestrator: stamps.stamp("orchestrator") }),
    watchAppEvents(bus, ["pools.changed"], () => true),
    abort,
    (a, b) => a.worker === b.worker && a.orchestrator === b.orchestrator,
  );
}
