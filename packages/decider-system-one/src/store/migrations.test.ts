import { expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { decidersMigrations } from "./migrations.ts";
import type { DecidersTables } from "./schema.ts";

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
      "decider_decisions_milestone",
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

test("the tuning migration adds mode, role and milestone kind columns and two indexes", async () => {
  const store = await createTestStore<OutboxTables & DecidersTables>({
    modules: [decidersMigrations],
  });
  try {
    const columns = await sql<{ name: string; notnull: number }>`
      select name, "notnull" from pragma_table_info('decider_decisions')
    `.execute(store.db);
    const byName = new Map(columns.rows.map((r) => [r.name, r.notnull]));
    for (const name of ["mode", "role", "milestone_kind"]) expect(byName.get(name)).toBe(0);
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

test("the milestone dedupe index is unique and partial, and the change index exists", async () => {
  const store = await createTestStore<OutboxTables & DecidersTables>({
    modules: [decidersMigrations],
  });
  try {
    const rows = await sql<{ name: string; sql: string }>`
      select name, sql from sqlite_master where type = 'index' and name like 'decider_decisions_%'
    `.execute(store.db);
    const byName = new Map(rows.rows.map((r) => [r.name, r.sql.toLowerCase()]));
    const milestone = byName.get("decider_decisions_milestone") ?? "";
    expect(milestone).toContain("unique");
    expect(milestone).toContain("where milestone_id is not null");
    const change = byName.get("decider_decisions_change") ?? "";
    expect(change).toContain("change_id");
    expect(change).toContain("occurred_at");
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
