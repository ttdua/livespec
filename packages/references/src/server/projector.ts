import type { DomainEvent } from "@livespec/contracts";
import type { Projector } from "@livespec/store";
import type { Kysely } from "kysely";
import { removeItem, upsertItem } from "../store/item-index.ts";
import type { ReferencesTables } from "../store/schema.ts";
import type { ItemSource } from "./item-source.ts";

/**
 * Feeds the search index inside the unit's transaction. A throwing source is a
 * defect: the error propagates and the whole unit rolls back.
 */
export function createReferencesProjector<DB extends ReferencesTables>(
  sources: readonly ItemSource[],
): Projector<DB, DomainEvent> {
  return {
    name: "references",
    async project(trx, events) {
      // Transaction<DB> with DB extends ReferencesTables only adds tables, but Kysely is invariant
      // in DB so TypeScript cannot relate it to Kysely<ReferencesTables>; narrow once here.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Kysely DB-parameter invariance
      const index = trx as unknown as Kysely<ReferencesTables>;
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
            if (op.op === "upsert") await upsertItem(index, event.projectId, op.item);
            else await removeItem(index, event.projectId, op.kind, op.id);
          }
        }
      }
    },
  };
}
