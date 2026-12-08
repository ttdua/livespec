import type { DomainEvent, EventBus, EventType } from "@livespec/contracts";

/** A `subscribe` for `signalStream`: signals when a `types` event passes `concerns`. */
export function watchEvents(
  bus: EventBus,
  types: readonly EventType[],
  concerns: (e: DomainEvent) => boolean,
): (onSignal: () => void) => () => void {
  // `subscribe` is overloaded per literal type; a runtime `EventType` needs the widened signature.
  const subscribe = bus.subscribe.bind(bus) as (
    type: EventType,
    h: (e: DomainEvent) => void,
  ) => () => void;
  return (onSignal) => {
    const offs = types.map((type) =>
      subscribe(type, (e) => {
        if (concerns(e)) onSignal();
      }),
    );
    return () => {
      for (const off of offs) off();
    };
  };
}
