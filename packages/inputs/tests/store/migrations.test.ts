import { afterEach, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { migrateToLatest, storeMigrations, type OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { sqliteInputsRepositories } from "../../src/store/index.ts";
import { inputsMigrations } from "../../src/store/migrations.ts";
import type { InputsTables } from "../../src/store/schema.ts";

type Db = OutboxTables & InputsTables;
let store: Awaited<ReturnType<typeof createTestStore<Db>>>;
afterEach(() => store.dispose());

test("creates the inputs tables and records the migration", async () => {
  store = await createTestStore<Db>({ modules: [inputsMigrations] });
  const tables = await sql<{
    name: string;
  }>`select name from sqlite_master where type = 'table'`.execute(store.db);
  const names = tables.rows.map((r) => r.name);
  for (const t of [
    "inputs",
    "input_transitions",
    "routing_records",
    "routing_redirects",
    "routing_issue_links",
  ]) {
    expect(names).toContain(t);
  }
  const done = await sql<{ name: string }>`select name from kysely_migration`.execute(store.db);
  expect(done.rows.map((r) => r.name)).toContain("202612080100_inputs_create_tables");
});

test("adds a nullable ack_line column", async () => {
  store = await createTestStore<Db>({ modules: [inputsMigrations] });
  const cols = await sql<{
    name: string;
    notnull: number;
  }>`select name, "notnull" from pragma_table_info('inputs')`.execute(store.db);
  expect(cols.rows.find((c) => c.name === "ack_line")).toMatchObject({ notnull: 0 });
  const done = await sql<{ name: string }>`select name from kysely_migration`.execute(store.db);
  expect(done.rows.map((r) => r.name)).toContain("202612260000_inputs_ack_line");
});

test("adds the named issues columns and the link table with its index", async () => {
  store = await createTestStore<Db>({ modules: [inputsMigrations] });
  for (const table of ["routing_records", "routing_redirects"]) {
    const cols = await sql<{
      name: string;
      notnull: number;
    }>`select name, "notnull" from pragma_table_info(${table})`.execute(store.db);
    expect(cols.rows.find((c) => c.name === "issues")).toMatchObject({ notnull: 0 });
  }
  const key = await sql<{
    name: string;
  }>`select name from pragma_table_info('routing_issue_links') where pk > 0 order by pk`.execute(
    store.db,
  );
  expect(key.rows.map((r) => r.name)).toEqual(["project_id", "message_id", "change_id", "issue"]);
  const index = await sql<{
    name: string;
  }>`select name from pragma_index_info('routing_issue_links_change') order by seqno`.execute(
    store.db,
  );
  expect(index.rows.map((r) => r.name)).toEqual(["project_id", "change_id", "issue"]);
});

test("a routing stored before the migration reads back without issues", async () => {
  const older = {
    module: inputsMigrations.module,
    migrations: Object.fromEntries(
      Object.entries(inputsMigrations.migrations).filter(([name]) => name < "202701020000"),
    ),
  };
  store = await createTestStore<Db>({ modules: [older] });
  await sql`insert into routing_records (project_id, message_id, decision, reason, evidence, at)
    values ('p1', 'm1', 'reply', 'because', '["q"]', 1)`.execute(store.db);
  await migrateToLatest(store.db, [storeMigrations, inputsMigrations]);
  const found = await sqliteInputsRepositories(store.db).routing.find(idOf("project", "p1"), "m1");
  expect(found?.current).toEqual({ decision: "reply" });
});
