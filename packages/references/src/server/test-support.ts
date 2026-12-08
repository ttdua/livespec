import { idOf, type ProjectId } from "@livespec/contracts";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import type { Kysely } from "kysely";
import type { ReferenceKind } from "../domain/kinds.ts";
import { referencesMigrations } from "../store/migrations.ts";
import { upsertItem } from "../store/item-index.ts";
import type { ReferencesTables } from "../store/schema.ts";
import type { IndexedItem } from "./item-source.ts";

export type TestDb = OutboxTables & ReferencesTables;

export const p1: ProjectId = idOf("project", "p1");
export const p2: ProjectId = idOf("project", "p2");

export async function newDb(): Promise<Kysely<TestDb>> {
  const { db } = await createTestStore<TestDb>({ modules: [referencesMigrations] });
  return db;
}

export function item(
  title: string,
  over: Partial<IndexedItem> & { kind?: ReferenceKind } = {},
): IndexedItem {
  return {
    kind: "change",
    id: over.id ?? title.toLowerCase().replaceAll(/\W+/g, "-"),
    version: 1,
    title,
    path: "",
    text: "",
    state: "open",
    open: true,
    updatedAt: new Date(0),
    ...over,
  };
}

export async function seed(
  db: Kysely<TestDb>,
  project: ProjectId,
  ...items: readonly IndexedItem[]
): Promise<void> {
  for (const i of items) await upsertItem(db, project, i);
}
