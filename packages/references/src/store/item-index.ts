import type { ProjectId } from "@livespec/contracts";
import type { Kysely } from "kysely";
import type { ReferenceKind } from "../domain/kinds.ts";
import type { IndexedItem } from "../server/item-source.ts";
import type { ReferencesTables } from "./schema.ts";

export const MAX_INDEXED_TEXT = 32_000;

export async function upsertItem(
  db: Kysely<ReferencesTables>,
  projectId: ProjectId,
  item: IndexedItem,
): Promise<void> {
  const text = item.text.slice(0, MAX_INDEXED_TEXT);
  const row = {
    project_id: projectId,
    kind: item.kind,
    item_id: item.id,
    version: item.version,
    title: item.title,
    path: item.path,
    text,
    state: item.state,
    open: item.open ? 1 : 0,
    updated_at: item.updatedAt.getTime(),
  };
  const { id } = await db
    .insertInto("reference_items")
    .values(row)
    .onConflict((oc) =>
      oc.columns(["project_id", "kind", "item_id"]).doUpdateSet({
        version: row.version,
        title: row.title,
        path: row.path,
        text: row.text,
        state: row.state,
        open: row.open,
        updated_at: row.updated_at,
      }),
    )
    .returning("id")
    .executeTakeFirstOrThrow();
  await db.deleteFrom("reference_items_fts").where("rowid", "=", id).execute();
  await db
    .insertInto("reference_items_fts")
    .values({ rowid: id, title: row.title, path: row.path, text })
    .execute();
}

export async function removeItem(
  db: Kysely<ReferencesTables>,
  projectId: ProjectId,
  kind: ReferenceKind,
  id: string,
): Promise<void> {
  const found = await db
    .selectFrom("reference_items")
    .select("id")
    .where("project_id", "=", projectId)
    .where("kind", "=", kind)
    .where("item_id", "=", id)
    .executeTakeFirst();
  if (found === undefined) return;
  await db.deleteFrom("reference_items_fts").where("rowid", "=", found.id).execute();
  await db.deleteFrom("reference_items").where("id", "=", found.id).execute();
}
