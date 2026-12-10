import type { ProjectId } from "@livespec/contracts";
import { sql, type Kysely } from "kysely";
import { kindOf, type ReferenceKind } from "../domain/kinds.ts";
import type { ReferencesTables } from "./schema.ts";

export type TitleRow = Readonly<{
  rowId: number;
  kind: ReferenceKind;
  id: string;
  version: number;
  title: string;
  path: string;
  state: string;
  open: boolean;
  updatedAt: number;
}>;

export type ItemRow = TitleRow & Readonly<{ text: string }>;

const FTS_MIN_TERM = 3;

/** Titles, paths and state of every item of the project (optionally one kind); no full text. */
export async function titlesOf(
  db: Kysely<ReferencesTables>,
  projectId: ProjectId,
  kind?: ReferenceKind,
): Promise<readonly TitleRow[]> {
  let q = db
    .selectFrom("reference_items")
    .select(["id", "kind", "item_id", "version", "title", "path", "state", "open", "updated_at"])
    .where("project_id", "=", projectId);
  if (kind !== undefined) q = q.where("kind", "=", kind);
  const rows = await q.execute();
  return rows.flatMap((r) => {
    const k = kindOf(r.kind);
    if (k === undefined) return [];
    return [toRow(r, k)];
  });
}

/** Row ids whose title, path or text contains `term` as one literal phrase. */
export async function textMatches(
  db: Kysely<ReferencesTables>,
  projectId: ProjectId,
  kind: ReferenceKind | undefined,
  term: string,
): Promise<ReadonlySet<number>> {
  if (term.length < FTS_MIN_TERM) return new Set();
  const phrase = `"${term.replaceAll('"', '""')}"`;
  let q = db
    .selectFrom("reference_items_fts")
    .innerJoin("reference_items", "reference_items.id", "reference_items_fts.rowid")
    .select("reference_items.id")
    .where(sql<boolean>`reference_items_fts match ${phrase}`)
    .where("reference_items.project_id", "=", projectId);
  if (kind !== undefined) q = q.where("reference_items.kind", "=", kind);
  return new Set((await q.execute()).map((r) => r.id));
}

/** Items of one kind by id in a single query; no query when `ids` is empty. */
export async function findItems(
  db: Kysely<ReferencesTables>,
  projectId: ProjectId,
  kind: ReferenceKind,
  ids: readonly string[],
): Promise<readonly ItemRow[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .selectFrom("reference_items")
    .selectAll()
    .where("project_id", "=", projectId)
    .where("kind", "=", kind)
    .where("item_id", "in", ids)
    .execute();
  return rows.map((r) => ({ ...toRow(r, kind), text: r.text }));
}

function toRow(
  r: {
    id: number;
    item_id: string;
    version: number;
    title: string;
    path: string;
    state: string;
    open: number;
    updated_at: number;
  },
  kind: ReferenceKind,
): TitleRow {
  return {
    rowId: r.id,
    kind,
    id: r.item_id,
    version: r.version,
    title: r.title,
    path: r.path,
    state: r.state,
    open: r.open === 1,
    updatedAt: r.updated_at,
  };
}
