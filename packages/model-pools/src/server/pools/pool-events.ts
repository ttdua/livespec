import type { AppEventPayloads, Clock, EventBus, IdGenerator, Logger } from "@livespec/contracts";
import { publishAfterCommit } from "@livespec/contracts/app";

export type PoolEvents = {
  changed(payload: AppEventPayloads["pools.changed"]): Promise<void>;
};

type Deps = { bus: EventBus; ids: IdGenerator; clock: Clock; logger: Logger };

/** Publishes `pools.changed` after a stored mutation; failures are only logged. */
export function createPoolEvents(deps: Deps): PoolEvents {
  const { bus, ids, clock, logger } = deps;
  return {
    changed: (payload) =>
      publishAfterCommit(
        bus,
        [{ id: ids.next("event"), type: "pools.changed", occurredAt: clock.now(), payload }],
        logger,
      ),
  };
}
