import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { migrateToLatest, storeMigrations, type OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { sessionsMigrations } from "../../src/store/migrations.ts";
import type { SessionsTables } from "../../src/store/schema.ts";
import { sqliteSessionRepository } from "../../src/store/session-repository.ts";

test("Migrations create the tables", async () => {
  const store = await createTestStore<OutboxTables & SessionsTables>({
    modules: [sessionsMigrations],
  });
  try {
    const rows = await sql<{ name: string }>`
      select name from sqlite_master where type = 'table'
    `.execute(store.db);
    const names = rows.rows.map((r) => r.name);
    const tables = ["sessions", "session_effort_triggers", "session_activity", "session_turns"];
    for (const table of tables) {
      expect(names).toContain(table);
    }
  } finally {
    await store.dispose();
  }
});

test("The migration is named for the sessions module", () => {
  expect(sessionsMigrations.module).toBe("sessions");
  expect(Object.keys(sessionsMigrations.migrations)).toEqual([
    "202612200000_sessions_create_tables",
    "202612240000_sessions_brief",
    "202612250000_sessions_effort_triggers",
    "202701030000_sessions_turns",
    "202701040000_sessions_dispatch_facts",
    "202701040002_sessions_detail_and_hold",
    "202701090000_sessions_role_key",
  ]);
});

test("A milestone row becomes an effort trigger row", async () => {
  const previous = {
    module: sessionsMigrations.module,
    migrations: Object.fromEntries(
      Object.entries(sessionsMigrations.migrations).filter(
        ([name]) => name < "202612250000_sessions_effort_triggers",
      ),
    ),
  };
  const store = await createTestStore<OutboxTables & SessionsTables>({ modules: [previous] });
  try {
    await sql`
      insert into session_milestones (input_id, session_id, kind, milestone_id, outcome, decision_id)
      values ('i-1', 's-1', 'phase', 'm-1', 'kept', 'd-1')
    `.execute(store.db);
    await migrateToLatest(store.db, [storeMigrations, sessionsMigrations]);
    const rows = await sql<Record<string, unknown>>`
      select * from session_effort_triggers
    `.execute(store.db);
    expect(rows.rows).toEqual([
      {
        input_id: "i-1",
        session_id: "s-1",
        kind: "phase",
        trigger_id: "m-1",
        outcome: "kept",
        decision_id: "d-1",
        decided_at: null,
      },
    ]);
  } finally {
    await store.dispose();
  }
});

/** The module as it was before `name` shipped. */
const before = (name: string) => ({
  module: sessionsMigrations.module,
  migrations: Object.fromEntries(
    Object.entries(sessionsMigrations.migrations).filter(([n]) => n < name),
  ),
});

test("Older rows have no detail", async () => {
  const store = await createTestStore<OutboxTables & SessionsTables>({
    modules: [before("202701040002")],
  });
  try {
    await sql`
      insert into session_activity (session_id, seq, kind, text, at)
      values ('s-1', 1, 'tool-call', 'Edit a.ts completed', '2026-12-01T00:00:00.000Z')
    `.execute(store.db);
    await migrateToLatest(store.db, [storeMigrations, sessionsMigrations]);
    const repo = sqliteSessionRepository(store.db);
    const id = idOf("session", "s-1");
    expect(await repo.activity(id, 0, 10)).toStrictEqual([
      { seq: 1, kind: "tool-call", text: "Edit a.ts completed", at: new Date("2026-12-01") },
    ]);
    expect(await repo.activityDetail(id, 1)).toBeUndefined();
  } finally {
    await store.dispose();
  }
});

test("A session stored before the dispatch facts reads with their defaults", async () => {
  const store = await createTestStore<OutboxTables & SessionsTables>({
    modules: [before("202701040000")],
  });
  try {
    await sql`
      insert into sessions
        (id, project_id, subject_kind, subject_id, role, task_id, cwd, work, state, created_at)
      values ('s-1', 'p-1', 'change', 'c-1', 'scout', 't-1', '/w', '{"kind":"scout"}', 'idle',
        '2026-12-15T10:00:00.000Z')
    `.execute(store.db);
    await migrateToLatest(store.db, [storeMigrations, sessionsMigrations]);
    const found = await sqliteSessionRepository(store.db).find(idOf("session", "s-1"));
    expect(found).toMatchObject({ unitId: null, attempt: 1, triedModels: [], pin: null });
  } finally {
    await store.dispose();
  }
});

test("Older sessions get the role key of their role or task", async () => {
  const store = await createTestStore<OutboxTables & SessionsTables>({
    modules: [before("202701090000")],
  });
  try {
    for (const [id, role] of [
      ["s-1", "main"],
      ["s-2", "shaping"],
      ["s-3", "scout"],
    ]) {
      await sql`
        insert into sessions
          (id, project_id, subject_kind, subject_id, role, task_id, cwd, work, state, created_at)
        values (${id}, 'p-1', 'change', 'c-1', ${role}, 't-1', '/w', '{"kind":"scout"}', 'idle',
          '2026-12-15T10:00:00.000Z')
      `.execute(store.db);
    }
    await migrateToLatest(store.db, [storeMigrations, sessionsMigrations]);
    const stored = await sqliteSessionRepository(store.db).listBySubject({
      kind: "change",
      id: idOf("change", "c-1"),
    });
    expect(stored.map((s) => s.roleKey)).toEqual(["main", "shaping", "t-1"]);
  } finally {
    await store.dispose();
  }
});
