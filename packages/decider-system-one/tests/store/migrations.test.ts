import { expect, test } from "bun:test";
import { migrateToLatest, storeMigrations, type OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { idOf } from "@livespec/contracts";
import { decidersMigrations } from "../../src/store/migrations.ts";
import type { DecidersTables } from "../../src/store/schema.ts";
import { sqliteDeciderStore } from "../../src/store/sqlite-store.ts";

test("the deciders migration creates the four tables and two indexes", async () => {
  const store = await createTestStore<OutboxTables & DecidersTables>({
    modules: [decidersMigrations],
  });
  try {
    const rows = await sql<{ name: string }>`
      select name from sqlite_master where type in ('table', 'index')
    `.execute(store.db);
    const names = rows.rows.map((r) => r.name);
    for (const expected of [
      "decider_entries",
      "decider_settings",
      "decider_effort_params",
      "decider_decisions",
      "decider_decision_triggers",
      "decider_decisions_change",
    ]) {
      expect(names).toContain(expected);
    }
  } finally {
    await store.dispose();
  }
});

test("the rubric migration adds nullable version and brief length columns", async () => {
  const store = await createTestStore<OutboxTables & DecidersTables>({
    modules: [decidersMigrations],
  });
  try {
    const cols = await sql<{ name: string; notnull: number }>`
      select name, "notnull" from pragma_table_info('decider_decisions')
      where name in ('rubric_version', 'brief_chars') order by name
    `.execute(store.db);
    expect(cols.rows.map((r) => [r.name, r.notnull])).toEqual([
      ["brief_chars", 0],
      ["rubric_version", 0],
    ]);
  } finally {
    await store.dispose();
  }
});

test("the tier migration adds the tier parameter table and the decision columns", async () => {
  const store = await createTestStore<OutboxTables & DecidersTables>({
    modules: [decidersMigrations],
  });
  try {
    const tables = await sql<{ name: string }>`
      select name from sqlite_master where type = 'table'
    `.execute(store.db);
    expect(tables.rows.map((r) => r.name)).toContain("decider_tier_params");
    const params = await sql<{ name: string; notnull: number }>`
      select name, "notnull" from pragma_table_info('decider_tier_params')
    `.execute(store.db);
    expect(params.rows.map((r) => [r.name, r.notnull])).toEqual([
      ["mode", 0],
      ["basic_max", 0],
      ["broad_max", 1],
      ["frontier_min", 0],
    ]);
    const columns = await sql<{ name: string }>`
      select name from pragma_table_info('decider_decisions')
    `.execute(store.db);
    const names = columns.rows.map((r) => r.name);
    expect(names).toContain("tier");
    expect(names).toContain("answered_by");
  } finally {
    await store.dispose();
  }
});

test("the tuning migration adds mode and role columns and two indexes", async () => {
  const store = await createTestStore<OutboxTables & DecidersTables>({
    modules: [decidersMigrations],
  });
  try {
    const columns = await sql<{ name: string; notnull: number }>`
      select name, "notnull" from pragma_table_info('decider_decisions')
    `.execute(store.db);
    const byName = new Map(columns.rows.map((r) => [r.name, r.notnull]));
    for (const name of ["mode", "role"]) expect(byName.get(name)).toBe(0);
    const indexes = await sql<{ name: string; sql: string }>`
      select name, sql from sqlite_master where type = 'index' and name like 'decider_decisions_%'
    `.execute(store.db);
    const sqlOf = new Map(indexes.rows.map((r) => [r.name, r.sql.toLowerCase()]));
    expect(sqlOf.get("decider_decisions_tuning")).toContain("(mode, occurred_at)");
    expect(sqlOf.get("decider_decisions_session")).toContain("(session_id, occurred_at)");
  } finally {
    await store.dispose();
  }
});

test("the change index exists and the milestone columns and index are gone", async () => {
  const store = await createTestStore<OutboxTables & DecidersTables>({
    modules: [decidersMigrations],
  });
  try {
    const rows = await sql<{ name: string; sql: string }>`
      select name, sql from sqlite_master where type = 'index' and name like 'decider_decisions_%'
    `.execute(store.db);
    const byName = new Map(rows.rows.map((r) => [r.name, r.sql.toLowerCase()]));
    expect(byName.has("decider_decisions_milestone")).toBe(false);
    const change = byName.get("decider_decisions_change") ?? "";
    expect(change).toContain("change_id");
    expect(change).toContain("occurred_at");
    const columns = await sql<{ name: string }>`
      select name from pragma_table_info('decider_decisions')
    `.execute(store.db);
    const names = columns.rows.map((r) => r.name);
    expect(names).not.toContain("milestone_id");
    expect(names).not.toContain("milestone_kind");
    const triggers = await sql<{ name: string; sql: string }>`
      select name, sql from sqlite_master where tbl_name = 'decider_decision_triggers' and sql is not null
    `.execute(store.db);
    expect(triggers.rows.some((r) => r.sql.toLowerCase().includes("unique"))).toBe(true);
  } finally {
    await store.dispose();
  }
});

test("the triggers migration turns stored milestones into triggers", async () => {
  const previous = {
    module: decidersMigrations.module,
    migrations: Object.fromEntries(
      Object.entries(decidersMigrations.migrations).filter(
        ([name]) => name < "202612250000_deciders_decision_triggers",
      ),
    ),
  };
  const store = await createTestStore<OutboxTables & DecidersTables>({ modules: [previous] });
  try {
    const insert = (id: string, milestone: string, kind: string | null) =>
      sql`
      insert into decider_decisions
        (id, project_id, change_id, session_id, milestone_id, kind, request_id, occurred_at,
         entry, failed_entries, answer, reason, effort, milestone_kind)
      values (${id}, 'project-1', 'change-a', 'session-1', ${milestone}, 'effort', ${`req-${id}`},
        '2026-12-11T10:00:00.000Z', 'one', '[]', null, 'r', null, ${kind})
    `.execute(store.db);
    await insert("d1", "m-1", "gate");
    await insert("d0", "m-0", null);
    await migrateToLatest(store.db, [storeMigrations, decidersMigrations]);
    const rows = await sql<{
      decision_id: string;
      kind: string;
      trigger_id: string;
      position: number;
    }>`
      select decision_id, kind, trigger_id, position from decider_decision_triggers
      order by trigger_id
    `.execute(store.db);
    expect(rows.rows).toEqual([
      { decision_id: "d0", kind: "gate", trigger_id: "m-0", position: 0 },
      { decision_id: "d1", kind: "gate", trigger_id: "m-1", position: 0 },
    ]);
    const found = await sqliteDeciderStore(store.db).findDecisionsByTriggers(
      idOf("session", "session-1"),
      ["m-1"],
    );
    expect(found.latest).toMatchObject({ id: "d1", triggers: [{ kind: "gate", id: "m-1" }] });
  } finally {
    await store.dispose();
  }
});

test("the tuning tables migration creates four tables and the history index", async () => {
  const store = await createTestStore<OutboxTables & DecidersTables>({
    modules: [decidersMigrations],
  });
  try {
    const rows = await sql<{ name: string; sql: string }>`
      select name, sql from sqlite_master where name like 'decider_tuning_%'
    `.execute(store.db);
    const sqlOf = new Map(rows.rows.map((r) => [r.name, r.sql.toLowerCase()]));
    for (const table of ["targets", "policy", "state", "history"]) {
      expect(sqlOf.has(`decider_tuning_${table}`)).toBe(true);
    }
    expect(sqlOf.get("decider_tuning_history_lookup")).toContain("(parameter, mode, at)");
    expect(sqlOf.get("decider_tuning_policy")).toContain("check (id = 1)");
  } finally {
    await store.dispose();
  }
});
