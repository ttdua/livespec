import { sql } from "kysely";
import type { ModuleMigrations, OutboxTables } from "@livespec/store";
import type { DocKind } from "../domain/records.ts";

export interface DocsItemsTable {
  id: string;
  project_id: string;
  kind: DocKind;
  /** Milliseconds since epoch. */
  created_at: number;
}

export interface DocsVersionsTable {
  item_id: string;
  version: number;
  /** Canonical JSON. */
  content: string;
  /** 0 or 1. */
  removed: number;
  change_id: string;
  created_at: number;
}

export interface DocsDeltaOpsTable {
  change_id: string;
  item_id: string;
  project_id: string;
  kind: DocKind;
  op: string;
  base_version: number | null;
  content: string | null;
  requirement_bases: string | null;
  seq: number;
}

export interface DocsLocksTable {
  project_id: string;
  lock_key: string;
  scope: string;
  capability_id: string | null;
  change_id: string;
}

export interface DocsDeltaRevisionsTable {
  change_id: string;
  revision: number;
  /** Milliseconds since epoch. */
  updated_at: number;
}

export interface DocsTables {
  docs_items: DocsItemsTable;
  docs_versions: DocsVersionsTable;
  docs_delta_ops: DocsDeltaOpsTable;
  docs_locks: DocsLocksTable;
  docs_delta_revisions: DocsDeltaRevisionsTable;
}

/** Tables of the database the docs repository runs on. */
export type DocsDb = DocsTables & OutboxTables;

export const docsMigrations: ModuleMigrations = {
  module: "docs",
  migrations: {
    "202612080100_docs_create_tables": {
      up: async (trx) => {
        await sql`
          create table docs_items (
            id text primary key,
            project_id text not null,
            kind text not null check (kind in
              ('capability','requirement','product','constraints','glossary-term','decision')),
            created_at integer not null
          )
        `.execute(trx);
        await sql`create index docs_items_project_id on docs_items (project_id)`.execute(trx);
        await sql`
          create table docs_versions (
            item_id text not null references docs_items (id),
            version integer not null check (version >= 1),
            content text not null,
            removed integer not null check (removed in (0,1)),
            change_id text not null,
            created_at integer not null,
            primary key (item_id, version)
          )
        `.execute(trx);
        await sql`
          create table docs_delta_ops (
            change_id text not null,
            item_id text not null,
            project_id text not null,
            kind text not null,
            op text not null check (op in ('add','change','remove')),
            base_version integer,
            content text,
            requirement_bases text,
            seq integer not null,
            primary key (change_id, item_id)
          )
        `.execute(trx);
        await sql`
          create table docs_locks (
            project_id text not null,
            lock_key text not null,
            scope text not null check (scope in ('item','capability')),
            capability_id text,
            change_id text not null,
            primary key (project_id, lock_key, scope)
          )
        `.execute(trx);
      },
    },
    "202701100000_docs_delta_revisions": {
      up: async (trx) => {
        await sql`
          create table docs_delta_revisions (
            change_id text primary key,
            revision integer not null check (revision >= 1),
            updated_at integer not null
          )
        `.execute(trx);
        await sql`
          insert into docs_delta_revisions (change_id, revision, updated_at)
          select distinct change_id, 1, ${Date.now()} from docs_delta_ops
        `.execute(trx);
      },
    },
  },
};
