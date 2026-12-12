import { EVENT_TYPES, type DomainEvent, type EventType } from "@livespec/contracts";
import type { IndexOp, ItemSource } from "../server/item-source.ts";

/** Item source driven by a per-event-type map; an `Error` result is thrown. */
export function fakeItemSource(
  name: string,
  map: Partial<Record<EventType, (e: DomainEvent) => readonly IndexOp[] | Error>>,
): ItemSource {
  return {
    name,
    eventTypes: EVENT_TYPES.filter((t) => t in map),
    async read(_trx, event) {
      const result = map[event.type]?.(event) ?? [];
      if (result instanceof Error) throw result;
      return result;
    },
  };
}
