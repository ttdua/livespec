import type { DomainEvent } from "@livespec/contracts";
import type { Projector } from "@livespec/store";
import type { Kysely } from "kysely";
import { removeItem, upsertItem } from "../store/item-index.ts";
import type { ReferencesTables } from "../store/schema.ts";
import type { ItemSource } from "./item-source.ts";

/**
 * Reaches the references tables of the app database `DB`. The composition root,
 * which knows the concrete `DB`, writes it as `(db) => db`, and the compiler
 * checks there that `DB` migrated the references tables. The projector cannot
 * derive it: an unresolved `DB` cannot be related to `ReferencesTables` through
 * Kysely's conditional types (TS2322).
 */
export type ReferencesIndexOf<DB> = (db: Kysely<DB>) => Kysely<ReferencesTables>;

/**
 * Feeds the search index inside the unit's transaction. A throwing source is a
 * defect: the error propagates and the whole unit rolls back.
 *
 * `DB` is the app database; each source sees only its own tables of it.
 */
export function createReferencesProjector<DB>(
  sources: readonly ItemSource<DB>[],
  indexOf: ReferencesIndexOf<DB>,
): Projector<DB, DomainEvent> {
  return {
    name: "references",
    async project(trx, events) {
      const index = indexOf(trx);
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
