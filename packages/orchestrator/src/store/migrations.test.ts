import { afterEach, expect, test } from "bun:test";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { orchestratorMigrations } from "./migrations.ts";
import type { OrchestratorDb } from "./schema.ts";

let store: Awaited<ReturnType<typeof createTestStore<OrchestratorDb>>>;
afterEach(() => store.dispose());

test("Migrations create the tables", async () => {
  store = await createTestStore<OrchestratorDb>({ modules: [orchestratorMigrations] });
  const tables = await sql<{
    name: string;
  }>`select name from sqlite_master where type = 'table'`.execute(store.db);
  const names = tables.rows.map((r) => r.name);
  for (const t of [
    "orchestrator_chat_messages",
    "orchestrator_chat_refs",
    "orchestrator_conversations",
    "orchestrator_own_requests",
    "orchestrator_pending_scope_decisions",
    "orchestrator_undelivered_events",
  ]) {
    expect(names).toContain(t);
  }
  const done = await sql<{ name: string }>`select name from kysely_migration`.execute(store.db);
  expect(done.rows.map((r) => r.name)).toContain("202612260000_orchestrator_create_tables");
});
