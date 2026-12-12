import type { DomainEvent, EventType } from "@livespec/contracts";
import type { Transaction } from "kysely";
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
 * Turns domain events into index operations. `trx` is the app's composed
 * transaction; each source narrows it to its own tables.
 *
 * `any` is the database parameter because no checked type exists: the projector
 * only knows `ReferencesTables`, and making it generic over the app database hits
 * the same Kysely limit as `transact` (an unresolved `DB extends X` is not
 * assignable to `X` through Kysely's conditional types, TS2322).
 */
export type ItemSource = Readonly<{
  name: string;
  eventTypes: readonly EventType[];
  // oxlint-disable-next-line typescript/no-explicit-any -- see the comment above: Kysely cannot relate an unresolved app database to a source's tables
  read(trx: Transaction<any>, event: DomainEvent): Promise<readonly IndexOp[]>;
}>;
