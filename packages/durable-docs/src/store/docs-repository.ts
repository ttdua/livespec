import type { Kysely, Selectable } from "kysely";
import {
  idOf,
  isOneOf,
  type ChangeId,
  type DomainEvent,
  type ProjectId,
} from "@livespec/contracts";
import type { Clock, UnitOfWork } from "@livespec/store";
import { transact } from "@livespec/store";
import { toDocItem, withoutContent } from "../domain/content.ts";
import {
  DELTA_OPS,
  DOC_KINDS,
  LOCK_SCOPES,
  type DeltaOp,
  type DeltaOpName,
  type DocKind,
  type ItemVersion,
  type LockScope,
  type SpecLock,
} from "../domain/records.ts";
import type { DocsRepository, DocsTx } from "../ports.ts";
import { canonicalJson, decodeBases, decodeContent, decodeVersionContent } from "./codec.ts";
import type { DocsDb, DocsDeltaOpsTable, DocsLocksTable, DocsVersionsTable } from "./schema.ts";

type VersionRow = Selectable<DocsVersionsTable> & { kind: string };

/** A stored kind outside the known set is a defect: the row is corrupt. */
function kindOf(table: string, itemId: string, kind: string): DocKind {
  if (!isOneOf(DOC_KINDS, kind))
    throw new Error(`corrupt ${table} row for item ${itemId}: unknown kind ${kind}`);
  return kind;
}

function opOf(itemId: string, op: string): DeltaOpName {
  if (!isOneOf(DELTA_OPS, op))
    throw new Error(`corrupt docs_delta_ops row for item ${itemId}: unknown op ${op}`);
  return op;
}

function scopeOf(lockKey: string, scope: string): LockScope {
  if (!isOneOf(LOCK_SCOPES, scope))
    throw new Error(`corrupt docs_locks row for lock ${lockKey}: unknown scope ${scope}`);
  return scope;
}

const toVersion = (r: VersionRow): ItemVersion => {
  const kind = kindOf("docs_items", r.item_id, r.kind);
  return {
    ...decodeVersionContent(r.item_id, kind, r.content),
    itemId: idOf("doc", r.item_id),
    version: r.version,
    removed: r.removed === 1,
    changeId: idOf("change", r.change_id),
    createdAt: new Date(r.created_at),
  };
};

const toOp = (r: Selectable<DocsDeltaOpsTable>): DeltaOp => {
  const kind = kindOf("docs_delta_ops", r.item_id, r.kind);
  return {
    changeId: idOf("change", r.change_id),
    projectId: idOf("project", r.project_id),
    itemId: idOf("doc", r.item_id),
    ...(r.content === null
      ? withoutContent(kind)
      : decodeContent("docs_delta_ops", r.item_id, kind, r.content)),
    op: opOf(r.item_id, r.op),
    baseVersion: r.base_version,
    requirementBases:
      r.requirement_bases === null
        ? null
        : decodeBases("docs_delta_ops", r.item_id, r.requirement_bases),
    seq: r.seq,
  };
};

const toLock = (r: Selectable<DocsLocksTable>): SpecLock => ({
  projectId: idOf("project", r.project_id),
  key: r.lock_key,
  scope: scopeOf(r.lock_key, r.scope),
  capabilityId: r.capability_id === null ? null : idOf("doc", r.capability_id),
  changeId: idOf("change", r.change_id),
});

function versionRows(db: Kysely<DocsDb>, p: ProjectId) {
  return db
    .selectFrom("docs_versions")
    .innerJoin("docs_items", "docs_items.id", "docs_versions.item_id")
    .where("docs_items.project_id", "=", p)
    .select([
      "docs_versions.item_id",
      "docs_versions.version",
      "docs_versions.content",
      "docs_versions.removed",
      "docs_versions.change_id",
      "docs_versions.created_at",
      "docs_items.kind",
    ]);
}

/** The version reads of `DocsTx` through `db`; inside a unit, pass its transaction. */
export function docsReads(db: Kysely<DocsDb>): Pick<DocsTx, "living" | "history" | "histories"> {
  return {
    async living(p) {
      const rows = await versionRows(db, p)
        .where((eb) =>
          eb(
            "docs_versions.version",
            "=",
            eb
              .selectFrom("docs_versions as latest")
              .select((q) => q.fn.max("latest.version").as("v"))
              .whereRef("latest.item_id", "=", "docs_versions.item_id"),
          ),
        )
        .where("docs_versions.removed", "=", 0)
        .orderBy("docs_versions.item_id")
        .execute();
      return rows.map((r) => toDocItem(toVersion(r)));
    },
    async history(p, itemId) {
      const rows = await versionRows(db, p)
        .where("docs_versions.item_id", "=", itemId)
        .orderBy("docs_versions.version")
        .execute();
      return rows.map(toVersion);
    },
    async histories(p, itemIds) {
      if (itemIds.length === 0) return [];
      const rows = await versionRows(db, p)
        .where("docs_versions.item_id", "in", itemIds)
        .orderBy("docs_versions.item_id")
        .orderBy("docs_versions.version")
        .execute();
      return rows.map(toVersion);
    },
  };
}

/** Docs operations bound to an open unit of work; their events are recorded on it. */
export function docsTxOf(uow: UnitOfWork<DocsDb, DomainEvent>): DocsTx {
  const { trx } = uow;
  return {
    ...docsReads(trx),
    async ops(c) {
      const rows = await trx
        .selectFrom("docs_delta_ops")
        .selectAll()
        .where("change_id", "=", c)
        .orderBy("seq")
        .execute();
      return rows.map(toOp);
    },
    async openOps(p) {
      const rows = await trx
        .selectFrom("docs_delta_ops")
        .selectAll()
        .where("project_id", "=", p)
        .orderBy("change_id")
        .orderBy("seq")
        .execute();
      return rows.map(toOp);
    },
    async putOp(op) {
      const row = {
        change_id: op.changeId,
        item_id: op.itemId,
        project_id: op.projectId,
        kind: op.kind,
        op: op.op,
        base_version: op.baseVersion,
        content: op.content === null ? null : canonicalJson(op.content),
        requirement_bases: op.requirementBases === null ? null : canonicalJson(op.requirementBases),
        seq: op.seq,
      };
      await trx
        .insertInto("docs_delta_ops")
        .values(row)
        .onConflict((oc) => oc.columns(["change_id", "item_id"]).doUpdateSet(row))
        .execute();
    },
    async deleteOp(c, itemId) {
      await trx
        .deleteFrom("docs_delta_ops")
        .where("change_id", "=", c)
        .where("item_id", "=", itemId)
        .execute();
    },
    async locks(p) {
      const rows = await trx
        .selectFrom("docs_locks")
        .selectAll()
        .where("project_id", "=", p)
        .orderBy("lock_key")
        .orderBy("scope")
        .execute();
      return rows.map(toLock);
    },
    async addLock(l) {
      const held = await trx
        .selectFrom("docs_locks")
        .select("change_id")
        .where("project_id", "=", l.projectId)
        .where("lock_key", "=", l.key)
        .where("scope", "=", l.scope)
        .executeTakeFirst();
      if (held === undefined) {
        await trx
          .insertInto("docs_locks")
          .values({
            project_id: l.projectId,
            lock_key: l.key,
            scope: l.scope,
            capability_id: l.capabilityId,
            change_id: l.changeId,
          })
          .execute();
      } else if (held.change_id !== l.changeId) {
        throw new Error(`lock ${l.key} is held by ${held.change_id}`);
      }
    },
    async insertVersion(p, v) {
      if (v.version === 1) {
        await trx
          .insertInto("docs_items")
          .values({
            id: v.itemId,
            project_id: p,
            kind: v.kind,
            created_at: v.createdAt.getTime(),
          })
          .execute();
      }
      await trx
        .insertInto("docs_versions")
        .values({
          item_id: v.itemId,
          version: v.version,
          content: canonicalJson(v.content),
          removed: v.removed ? 1 : 0,
          change_id: v.changeId,
          created_at: v.createdAt.getTime(),
        })
        .execute();
    },
    recordEvent(event) {
      uow.recordEvent(event);
    },
    async bumpRevision(c, at) {
      await trx
        .insertInto("docs_delta_revisions")
        .values({ change_id: c, revision: 1, updated_at: at.getTime() })
        .onConflict((oc) =>
          oc.column("change_id").doUpdateSet((eb) => ({
            revision: eb("docs_delta_revisions.revision", "+", 1),
            updated_at: at.getTime(),
          })),
        )
        .execute();
    },
    async revision(c) {
      const row = await trx
        .selectFrom("docs_delta_revisions")
        .select(["revision", "updated_at"])
        .where("change_id", "=", c)
        .executeTakeFirst();
      return row === undefined
        ? undefined
        : { revision: row.revision, updatedAt: new Date(row.updated_at) };
    },
    async clearChange(c: ChangeId) {
      await trx.deleteFrom("docs_delta_ops").where("change_id", "=", c).execute();
      await trx.deleteFrom("docs_locks").where("change_id", "=", c).execute();
    },
  };
}

/**
 * SQLite `DocsRepository`. `clock` is part of the contract but unused: every
 * timestamp comes from the values passed in.
 */
export function createDocsRepository(db: Kysely<DocsDb>, clock: Clock): DocsRepository {
  return {
    async transaction<T>(work: (tx: DocsTx) => Promise<T>): Promise<T> {
      const { value } = await transact<DocsDb, DomainEvent, T>(db, clock, (uow) =>
        work(docsTxOf(uow)),
      );
      return value;
    },
  };
}
