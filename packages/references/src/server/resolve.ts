import type { ProjectId } from "@livespec/contracts";
import type { Kysely } from "kysely";
import { extractChips, type Chip } from "../domain/chips.ts";
import type { Reference } from "../domain/reference.ts";
import type { ReferencesTables } from "../store/schema.ts";
import { findItem } from "../store/search-queries.ts";
import type { IndexedItem } from "./item-source.ts";

export type Resolution =
  | { status: "current" | "changed"; referencedVersion: number; item: IndexedItem }
  | { status: "missing"; referencedVersion: number };

export async function resolveReference(
  db: Kysely<ReferencesTables>,
  projectId: ProjectId,
  ref: Reference,
): Promise<Resolution> {
  const row = await findItem(db, projectId, ref.kind, ref.id);
  if (row === undefined) return { status: "missing", referencedVersion: ref.version };
  const item: IndexedItem = {
    kind: row.kind,
    id: row.id,
    version: row.version,
    title: row.title,
    path: row.path,
    text: row.text,
    state: row.state,
    open: row.open,
    updatedAt: new Date(row.updatedAt),
  };
  const status = row.version === ref.version ? "current" : "changed";
  return { status, referencedVersion: ref.version, item };
}

export async function resolveChips(
  db: Kysely<ReferencesTables>,
  projectId: ProjectId,
  text: string,
): Promise<readonly { chip: Chip; resolution: Resolution }[]> {
  const out: { chip: Chip; resolution: Resolution }[] = [];
  for (const chip of extractChips(text)) {
    out.push({ chip, resolution: await resolveReference(db, projectId, chip.reference) });
  }
  return out;
}
