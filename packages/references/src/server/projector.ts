import type { DomainEvent } from "@livespec/contracts";
import type { Projector } from "@livespec/store";
import { removeItem, upsertItem } from "../store/item-index.ts";
import type { ReferencesTables } from "../store/schema.ts";
import type { ItemSource } from "./item-source.ts";

/**
 * Feeds the search index inside the unit's transaction. A throwing source is a
 * defect: the error propagates and the whole unit rolls back.
 */
export function createReferencesProjector(
  sources: readonly ItemSource[],
): Projector<ReferencesTables, DomainEvent> {
  return {
    name: "references",
    async project(trx, events) {
      for (const event of events) {
        for (const source of sources) {
          if (!source.eventTypes.includes(event.type)) continue;
          let ops;
          try {
            ops = await source.read(trx, event);
          } catch (cause) {
            const message = cause instanceof Error ? cause.message : String(cause);
            throw new Error(`item source ${source.name} failed: ${message}`, { cause });
          }
          for (const op of ops) {
            if (op.op === "upsert") await upsertItem(trx, event.projectId, op.item);
            else await removeItem(trx, event.projectId, op.kind, op.id);
          }
        }
      }
    },
  };
}
