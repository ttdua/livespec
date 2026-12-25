import { isOneOf, type ProjectId } from "@livespec/contracts";
import { FORGE_ITEM_KINDS } from "@livespec/references";
import type { Kysely } from "kysely";
import type { ForgeItemCopy } from "../domain/forge-item.ts";
import type { ForgeItemRepository } from "../server/ports.ts";
import type { ForgeItemsTables, ForgeItemTable } from "./schema.ts";

const STATES = ["open", "closed", "merged"] as const;

/** A stored kind or state outside the closed lists is a defect: the row is corrupt. */
function toCopy(row: ForgeItemTable): ForgeItemCopy {
  const { kind, state, number, title, body, version } = row;
  if (!isOneOf(FORGE_ITEM_KINDS, kind) || !isOneOf(STATES, state)) {
    throw new Error(`corrupt forge_items row for project ${row.project_id} number ${number}`);
  }
  return { kind, number, title, body, state, version, readAt: new Date(row.read_at) };
}

const toRow = (projectId: ProjectId, copy: ForgeItemCopy): ForgeItemTable => ({
  project_id: projectId,
  number: copy.number,
  kind: copy.kind,
  title: copy.title,
  body: copy.body,
  state: copy.state,
  version: copy.version,
  read_at: copy.readAt.getTime(),
});

export function sqliteForgeItemRepository(db: Kysely<ForgeItemsTables>): ForgeItemRepository {
  return {
    async find(projectId, numbers) {
      if (numbers.length === 0) return { copies: new Map(), misses: new Map() };
      const [copies, misses] = await Promise.all([
        db
          .selectFrom("forge_items")
          .selectAll()
          .where("project_id", "=", projectId)
          .where("number", "in", numbers)
          .execute(),
        db
          .selectFrom("forge_item_misses")
          .selectAll()
          .where("project_id", "=", projectId)
          .where("number", "in", numbers)
          .execute(),
      ]);
      return {
        copies: new Map(copies.map((row) => [row.number, toCopy(row)])),
        misses: new Map(misses.map((row) => [row.number, new Date(row.checked_at)])),
      };
    },
    async saveCopy(projectId, copy) {
      const row = toRow(projectId, copy);
      await db
        .insertInto("forge_items")
        .values(row)
        .onConflict((oc) => oc.columns(["project_id", "number"]).doUpdateSet(row))
        .execute();
      await db
        .deleteFrom("forge_item_misses")
        .where("project_id", "=", projectId)
        .where("number", "=", copy.number)
        .execute();
    },
    async saveMiss(projectId, number, checkedAt) {
      const copy = await db
        .selectFrom("forge_items")
        .select("number")
        .where("project_id", "=", projectId)
        .where("number", "=", number)
        .executeTakeFirst();
      if (copy !== undefined) return;
      const checked_at = checkedAt.getTime();
      await db
        .insertInto("forge_item_misses")
        .values({ project_id: projectId, number, checked_at })
        .onConflict((oc) => oc.columns(["project_id", "number"]).doUpdateSet({ checked_at }))
        .execute();
    },
  };
}
