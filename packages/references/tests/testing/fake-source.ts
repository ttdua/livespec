import { EVENT_TYPES, type DomainEvent, type EventType } from "@livespec/contracts";
import type { IndexOp, ItemSource } from "../../src/server/item-source.ts";

/**
 * Item source driven by a per-event-type map; an `Error` result is thrown. It reads
 * no table, so `DB` is whatever database the test wires it into.
 */
export function fakeItemSource<DB>(
  name: string,
  map: Partial<Record<EventType, (e: DomainEvent) => readonly IndexOp[] | Error>>,
): ItemSource<DB> {
  return {
    name,
    eventTypes: EVENT_TYPES.filter((t) => t in map),
    read: async (_db, event) => {
      const result = map[event.type]?.(event) ?? [];
      if (result instanceof Error) throw result;
      return result;
    },
  };
}
