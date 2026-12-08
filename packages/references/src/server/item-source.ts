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
 * transaction (`any` database); each source narrows it to its own tables.
 */
export type ItemSource = Readonly<{
  name: string;
  eventTypes: readonly EventType[];
  // oxlint-disable-next-line typescript/no-explicit-any -- composed transaction, narrowed by each source
  read(trx: Transaction<any>, event: DomainEvent): Promise<readonly IndexOp[]>;
}>;
