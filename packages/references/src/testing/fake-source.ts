import type { DomainEvent, EventType } from "@livespec/contracts";
import type { IndexOp, ItemSource } from "../server/item-source.ts";

/** Item source driven by a per-event-type map; an `Error` result is thrown. */
export function fakeItemSource(
  name: string,
  map: Partial<Record<EventType, (e: DomainEvent) => readonly IndexOp[] | Error>>,
): ItemSource {
  return {
    name,
    eventTypes: Object.keys(map) as EventType[],
    async read(_trx, event) {
      const result = map[event.type]?.(event) ?? [];
      if (result instanceof Error) throw result;
      return result;
    },
  };
}
