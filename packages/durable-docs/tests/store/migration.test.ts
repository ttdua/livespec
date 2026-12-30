import { expect, test } from "bun:test";
import { sql } from "kysely";
import { idOf } from "@livespec/contracts";
import { forgeMigrations } from "@livespec/forge";
import { projectsMigrations } from "@livespec/projects";
import { migrateToLatest, storeMigrations } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import {
  InMemoryEventBus,
  ManualClock,
  SequentialIdGenerator,
  noopTracer,
} from "@livespec/contracts/fakes";
import { createDocsRepository } from "../../src/store/docs-repository.ts";
import { createDurableDocs } from "../../src/services/durable-docs.ts";
import { docsMigrations, type DocsDb } from "../../src/store/schema.ts";
import { recordingLogger } from "../testing.ts";

// Latest migration of every module merged before `docs`. A database that already ran
// them must still accept the docs migration, so its name has to sort after all of them.
const EARLIER_MIGRATIONS = [
  "202612070000_store_create_effects",
  "202612070100_forge_create_connections",
  "202612080000_projects_create_tables",
];

test("docs migration sorts after every earlier module migration", () => {
  for (const name of Object.keys(docsMigrations.migrations)) {
    for (const earlier of EARLIER_MIGRATIONS) expect(name > earlier).toBe(true);
  }
});

// Forge as it was when `docs` merged: the later scope report migration is not part of it.
const connectionsMigration = forgeMigrations.migrations["202612070100_forge_create_connections"];
if (connectionsMigration === undefined) throw new Error("forge connections migration is missing");
const forgeThenDocs = {
  module: forgeMigrations.module,
  migrations: {
    "202612070100_forge_create_connections": connectionsMigration,
  },
};

test("Migration applies after earlier modules", async () => {
  await using store = await createTestStore({ modules: [forgeThenDocs, projectsMigrations] });
  const applied = await migrateToLatest(store.db, [
    storeMigrations,
    forgeThenDocs,
    projectsMigrations,
    docsMigrations,
  ]);
  expect(applied).toEqual(["202612080100_docs_create_tables", "202701100000_docs_delta_revisions"]);
  const { rows } = await sql<{ name: string }>`
    select name from sqlite_master where type = 'table' and name like '%docs_%' order by name
  `.execute(store.db);
  expect(rows.map((r) => r.name)).toEqual([
    "docs_delta_ops",
    "docs_delta_revisions",
    "docs_items",
    "docs_locks",
    "docs_versions",
  ]);
  const forge = await sql`select count(*) as n from forge_connections`.execute(store.db);
  expect(forge.rows).toEqual([{ n: 0 }]);
});

const createTables = docsMigrations.migrations["202612080100_docs_create_tables"];
if (createTables === undefined) throw new Error("docs tables migration is missing");
const docsBeforeRevisions = {
  module: docsMigrations.module,
  migrations: { "202612080100_docs_create_tables": createTables },
};

test("Existing delta after the migration", async () => {
  await using store = await createTestStore<DocsDb>({ modules: [docsBeforeRevisions] });
  await sql`
    insert into docs_delta_ops (change_id, item_id, project_id, kind, op, content, seq)
    values ('c1', 'd1', 'p1', 'product', 'add', '{"text":"a"}', 1),
      ('c1', 'd2', 'p1', 'constraints', 'add', '{"text":"b"}', 2)
  `.execute(store.db);
  const before = Date.now();

  await migrateToLatest(store.db, [storeMigrations, docsMigrations]);

  const docs = createDurableDocs({
    repo: createDocsRepository(store.db, { now: () => new Date(0) }),
    concurrency: { mode: async () => "lock" },
    clock: new ManualClock(new Date(0)),
    ids: new SequentialIdGenerator(),
    logger: recordingLogger().logger,
    tracer: noopTracer,
    bus: new InMemoryEventBus(),
  });
  const draft = await docs.draft(idOf("project", "p1"), idOf("change", "c1"));
  expect(draft?.revision).toBe(1);
  expect(draft?.updatedAt.getTime()).toBeGreaterThanOrEqual(before);
  expect(draft?.updatedAt.getTime()).toBeLessThanOrEqual(Date.now());
});
