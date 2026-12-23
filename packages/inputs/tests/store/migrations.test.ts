import { afterEach, expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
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
  for (const t of ["inputs", "input_transitions", "routing_records", "routing_redirects"]) {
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
