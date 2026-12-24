import type { AppEventPayloads, EventBus } from "@livespec/contracts";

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
