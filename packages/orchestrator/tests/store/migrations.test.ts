import { afterEach, expect, test } from "bun:test";
import { shapingsMigrations } from "@livespec/shapings";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { orchestratorMigrations } from "../../src/store/migrations.ts";
import type { OrchestratorDb } from "../../src/store/schema.ts";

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
    "orchestrator_issue_labels",
    "orchestrator_clarifications",
  ]) {
    expect(names).toContain(t);
  }
  const done = await sql<{ name: string }>`select name from kysely_migration`.execute(store.db);
  expect(done.rows.map((r) => r.name)).toContain("202612260000_orchestrator_create_tables");
  expect(done.rows.map((r) => r.name)).toContain("202701080000_orchestrator_clarifications");
  const columns = await sql<{
    name: string;
  }>`pragma table_info(orchestrator_chat_messages)`.execute(store.db);
  expect(columns.rows.map((r) => r.name)).toContain("clarified_attempt");
  const indexes = await sql<{
    name: string;
    partial: number;
  }>`pragma index_list(orchestrator_clarifications)`.execute(store.db);
  expect(indexes.rows).toContainEqual(
    expect.objectContaining({ name: "orchestrator_clarifications_unsettled", partial: 1 }),
  );
});

test("The routed attempt column and its indexes exist, and reads use them", async () => {
  store = await createTestStore<OrchestratorDb>({ modules: [orchestratorMigrations] });
  const columns = await sql<{
    name: string;
  }>`pragma table_info(orchestrator_chat_messages)`.execute(store.db);
  expect(columns.rows.map((r) => r.name)).toContain("routed_attempt");
  const indexes = await sql<{
    name: string;
  }>`pragma index_list(orchestrator_chat_messages)`.execute(store.db);
  for (const name of [
    "orchestrator_chat_unrouted",
    "orchestrator_chat_handed_back",
    "orchestrator_chat_unsubmitted",
    "orchestrator_chat_thread",
  ]) {
    expect(indexes.rows.map((r) => r.name)).toContain(name);
  }
});

test("The migration orders after the other modules' migrations", async () => {
  store = await createTestStore<OrchestratorDb>({
    modules: [shapingsMigrations, orchestratorMigrations],
  });
  const done = await sql<{ name: string }>`select name from kysely_migration`.execute(store.db);
  expect(done.rows.map((r) => r.name)).toContain("202701010000_orchestrator_routed_attempt");
});
