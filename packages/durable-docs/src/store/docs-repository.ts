import type { Kysely, Selectable, Transaction } from "kysely";
import { idOf, type ChangeId, type ProjectId } from "@livespec/contracts";
import type { Clock, OutboxTables } from "@livespec/store";
import { transact } from "@livespec/store";
import type {
  ContentOf,
  DeltaOp,
  DocItem,
  DocKind,
  ItemVersion,
  SpecLock,
} from "../domain/records.ts";
import type { DocsRepository, DocsTx } from "../ports.ts";
import { canonicalJson, decodeBases, decodeContent } from "./codec.ts";
import type { DocsDeltaOpsTable, DocsLocksTable, DocsTables, DocsVersionsTable } from "./schema.ts";

type Db = Kysely<DocsTables & OutboxTables>;
type Trx = Transaction<DocsTables & OutboxTables>;

type VersionRow = Selectable<DocsVersionsTable> & { kind: DocKind };

const toVersion = (r: VersionRow): ItemVersion => ({
  itemId: idOf("doc", r.item_id),
  kind: r.kind,
  version: r.version,
  content: decodeContent("docs_versions", r.item_id, r.kind, r.content) as ContentOf<DocKind>,
  removed: r.removed === 1,
  changeId: idOf("change", r.change_id),
  createdAt: new Date(r.created_at),
});

const toOp = (r: Selectable<DocsDeltaOpsTable>): DeltaOp => ({
  changeId: idOf("change", r.change_id),
  projectId: idOf("project", r.project_id),
  itemId: idOf("doc", r.item_id),
  kind: r.kind,
  op: r.op,
  baseVersion: r.base_version,
  content:
    r.content === null ? null : decodeContent("docs_delta_ops", r.item_id, r.kind, r.content),
  requirementBases:
    r.requirement_bases === null
      ? null
      : decodeBases("docs_delta_ops", r.item_id, r.requirement_bases),
  seq: r.seq,
});

const toLock = (r: Selectable<DocsLocksTable>): SpecLock => ({
  projectId: idOf("project", r.project_id),
  key: r.lock_key,
  scope: r.scope,
  capabilityId: r.capability_id === null ? null : idOf("doc", r.capability_id),
  changeId: idOf("change", r.change_id),
});

function versionRows(trx: Trx, p: ProjectId) {
  return trx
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

function createTx(trx: Trx): DocsTx {
  return {
    async living(p) {
      const rows = await versionRows(trx, p)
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
      return rows.map((r): DocItem => {
        const v = toVersion(r);
        return { id: v.itemId, kind: v.kind, version: v.version, content: v.content } as DocItem;
      });
    },
    async history(p, itemId) {
      const rows = await versionRows(trx, p)
        .where("docs_versions.item_id", "=", itemId)
        .orderBy("docs_versions.version")
        .execute();
      return rows.map(toVersion);
    },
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
export function createDocsRepository<DB extends OutboxTables & DocsTables>(
  db: Kysely<DB>,
  clock: Clock,
): DocsRepository {
  // DB extends the table sets, but Kysely cannot resolve generic table lookups; narrow once here.
  const docs = db as unknown as Db;
  return {
    async transaction<T>(work: (tx: DocsTx) => Promise<T>): Promise<T> {
      const { value } = await transact<DocsTables & OutboxTables, never, T>(docs, clock, (uow) =>
        work(createTx(uow.trx)),
      );
      return value;
    },
  };
}
