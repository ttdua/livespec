import type { ProjectId } from "@livespec/contracts";
import type { Kysely } from "kysely";
import { extractChips, type Chip } from "../domain/chips.ts";
import type { Reference } from "../domain/reference.ts";
import type { ReferenceKind } from "../domain/kinds.ts";
import type { ReferencesTables } from "../store/schema.ts";
import { findItems, type ItemRow } from "../store/search-queries.ts";
import type { IndexedItem } from "./item-source.ts";

export type Resolution =
  | { status: "current" | "changed"; referencedVersion: number; item: IndexedItem }
  | { status: "missing"; referencedVersion: number };

type ChipResolution = { chip: Chip; resolution: Resolution };

/** Distinct ids per kind, in first-seen order. */
export function groupByKind(refs: readonly Reference[]): ReadonlyMap<ReferenceKind, string[]> {
  const groups = new Map<ReferenceKind, Set<string>>();
  for (const { kind, id } of refs) {
    const ids = groups.get(kind) ?? new Set<string>();
    ids.add(id);
    groups.set(kind, ids);
  }
  return new Map([...groups].map(([kind, ids]) => [kind, [...ids]]));
}

function toResolution(row: ItemRow | undefined, ref: Reference): Resolution {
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

/** One result per reference, in input order; at most one query per kind. */
export async function resolveReferences(
  db: Kysely<ReferencesTables>,
  projectId: ProjectId,
  refs: readonly Reference[],
): Promise<readonly Resolution[]> {
  const fetched = await Promise.all(
    [...groupByKind(refs)].map(async ([kind, ids]) => {
      const rows = await findItems(db, projectId, kind, ids);
      return [kind, new Map(rows.map((r) => [r.id, r]))] as const;
    }),
  );
  const byKind = new Map(fetched);
  return refs.map((ref) => toResolution(byKind.get(ref.kind)?.get(ref.id), ref));
}

export async function resolveReference(
  db: Kysely<ReferencesTables>,
  projectId: ProjectId,
  ref: Reference,
): Promise<Resolution> {
  const [resolution] = await resolveReferences(db, projectId, [ref]);
  if (resolution === undefined) throw new Error("resolveReferences returned no resolution");
  return resolution;
}

export async function resolveChipsOf(
  db: Kysely<ReferencesTables>,
  projectId: ProjectId,
  texts: readonly string[],
): Promise<readonly (readonly ChipResolution[])[]> {
  const chipsPerText = texts.map((t) => extractChips(t));
  const resolutions = await resolveReferences(
    db,
    projectId,
    chipsPerText.flat().map((c) => c.reference),
  );
  let next = 0;
  return chipsPerText.map((chips) =>
    chips.map((chip) => {
      const resolution = resolutions[next++];
      if (resolution === undefined)
        throw new Error("resolveReferences returned too few resolutions");
      return { chip, resolution };
    }),
  );
}

export async function resolveChips(
  db: Kysely<ReferencesTables>,
  projectId: ProjectId,
  text: string,
): Promise<readonly ChipResolution[]> {
  const [chips] = await resolveChipsOf(db, projectId, [text]);
  if (chips === undefined) throw new Error("resolveChipsOf returned no entry");
  return chips;
}
