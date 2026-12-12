import type { DomainEvent, EventType } from "@livespec/contracts";
import type { Kysely } from "kysely";
import type { ReferenceKind } from "../domain/kinds.ts";

export type IndexedItem = Readonly<{
  kind: ReferenceKind;
  id: string;
  version: number;
  title: string;
  path: string;
  text: string;
  state: string;
  open: boolean;
  updatedAt: Date;
}>;

export type IndexOp =
  | { readonly op: "upsert"; readonly item: IndexedItem }
  | { readonly op: "remove"; readonly kind: ReferenceKind; readonly id: string };

/**
 * Turns domain events into index operations. `DB` is the owning module's own
 * tables: the source reads them through the unit's transaction and cannot see
 * any other module's tables.
 */
export type ItemSource<DB> = Readonly<{
  name: string;
  eventTypes: readonly EventType[];
  read: (db: Kysely<DB>, event: DomainEvent) => Promise<readonly IndexOp[]>;
}>;
