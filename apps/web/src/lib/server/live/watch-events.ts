import type { EventBus, EventOf, EventType } from "@livespec/contracts";

/** A `subscribe` for `signalStream`: signals when a `types` event passes `concerns`. */
export function watchEvents<T extends EventType>(
  bus: EventBus,
  types: readonly T[],
  concerns: (e: EventOf<T>) => boolean,
): (onSignal: () => void) => () => void {
  return (onSignal) => {
    const offs = types.map((type) =>
      bus.subscribe(type, (e) => {
        if (concerns(e)) onSignal();
      }),
    );
    return () => {
      for (const off of offs) off();
    };
  };
}
