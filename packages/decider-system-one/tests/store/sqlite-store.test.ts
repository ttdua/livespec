import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { OutboxTables } from "@livespec/store";
import { createTestStore, type TestStore } from "@livespec/store/testing";
import { sql } from "kysely";
import { idOf } from "@livespec/contracts";
import { EFFORT_SEED } from "../../src/domain/effort-params.ts";
import {
  CHANGE_A,
  SESSION_1,
  decisionOf,
  deciderStoreContract,
  entryOf,
  historyOf,
} from "../testing/store-contract.ts";
import { decisionToRow, triggerRows } from "../../src/store/rows.ts";
import { POLICY_SEED } from "../../src/domain/tuning/policy.ts";
import { decidersMigrations } from "../../src/store/migrations.ts";
import { sqliteDeciderStore } from "../../src/store/sqlite-store.ts";
import type { DecidersTables } from "../../src/store/schema.ts";
import { defined } from "../testing/defined.ts";
import { buildKit, context, rulesSession, sessionRequest } from "../testing/service-kit.ts";

type Db = OutboxTables & DecidersTables;

deciderStoreContract(async () => {
  const store = await createTestStore<Db>({ modules: [decidersMigrations] });
  return { store: sqliteDeciderStore(store.db), dispose: () => store.dispose() };
});

describe("sqlite decider store specifics", () => {
  let store: TestStore<Db>;
  beforeEach(async () => {
    store = await createTestStore<Db>({ modules: [decidersMigrations] });
  });
  afterEach(() => store.dispose());

  test("reads bind a fixed number of parameters whatever the row count", async () => {
    await sql`
      with recursive n(i) as (select 1 union all select i + 1 from n where i < 300)
      insert into decider_decisions
        (id, project_id, change_id, session_id, kind, request_id, occurred_at, entry,
         failed_entries, answer, reason, effort, mode)
      select 'e' || i, 'project-1', 'change-a', 's' || (i % 3), 'effort', 'r' || i,
        '2026-12-11T10:00:00.000Z', 'one', '[]', null, 'r', null, 'standard' from n
    `.execute(store.db);
    await sql`
      with recursive n(i) as (select 1 union all select i + 1 from n where i < 300)
      insert into decider_decision_triggers (decision_id, session_id, trigger_id, kind, position)
      select 'e' || i, 's' || (i % 3), 't' || i, 'gate', 0 from n
    `.execute(store.db);
    await sql`
      insert into decider_decisions
        (id, project_id, change_id, session_id, kind, request_id, occurred_at, entry,
         failed_entries, answer, reason, effort, mode)
      values ('s0', 'project-1', 'change-a', 's0', 'session', 'q0',
        '2026-12-11T09:00:00.000Z', 'one', '[]', null, 'r', null, 'standard')
    `.execute(store.db);
    const parameterCounts: number[] = [];
    const counted = store.db.withPlugin({
      transformQuery: (args) => {
        parameterCounts.push(
          store.db.getExecutor().compileQuery(args.node, args.queryId).parameters.length,
        );
        return args.node;
      },
      transformResult: async (args) => args.result,
    });
    const sqlite = sqliteDeciderStore(counted);
    const listed = await sqlite.listDecisions(CHANGE_A);
    expect(listed).toHaveLength(301);
    expect(listed.find((r) => r.id === "e300")?.triggers).toEqual([{ kind: "gate", id: "t300" }]);
    const tuning = await sqlite.listTuningDecisions("standard", 500);
    expect(tuning.find((r) => r.id === "e3")?.triggers).toEqual([{ kind: "gate", id: "t3" }]);
    expect(Math.max(...parameterCounts)).toBeLessThanOrEqual(10);
  });

  test("three queries regardless of rows", async () => {
    const countFor = async (sessions: number) => {
      const queries: string[] = [];
      const t = await createTestStore<Db>({ modules: [decidersMigrations] });
      try {
        const records = Array.from({ length: sessions }, (_, i) => i).flatMap((i) => {
          const sessionId = idOf("session", `s-${i}`);
          const at = new Date(Date.UTC(2026, 11, 1) + i * 1000);
          return [
            decisionOf(`s${i}`, { kind: "session", mode: "standard", sessionId }, at.toISOString()),
            ...Array.from({ length: 10 }, (_, j) =>
              decisionOf(
                `e${i}-${j}`,
                {
                  kind: "effort",
                  mode: "standard",
                  sessionId,
                  triggers: [{ kind: "gate", id: `m${j}` }],
                },
                at.toISOString(),
              ),
            ),
          ];
        });
        const rows = records.map(decisionToRow);
        await t.db.transaction().execute(async (trx) => {
          for (let i = 0; i < rows.length; i += 50) {
            await trx
              .insertInto("decider_decisions")
              .values(rows.slice(i, i + 50))
              .execute();
          }
        });
        const triggers = records.flatMap(triggerRows);
        await t.db.transaction().execute(async (trx) => {
          for (let i = 0; i < triggers.length; i += 50) {
            await trx
              .insertInto("decider_decision_triggers")
              .values(triggers.slice(i, i + 50))
              .execute();
          }
        });
        queries.length = 0;
        const counted = t.db.withPlugin({
          transformQuery: (args) => args.node,
          transformResult: async (args) => {
            queries.push(String(args.queryId.queryId));
            return args.result;
          },
        });
        await sqliteDeciderStore(counted).listTuningDecisions("standard", 500);
        return queries.length;
      } finally {
        await t.dispose();
      }
    };
    expect(await countFor(10)).toBe(3);
    expect(await countFor(2000)).toBe(3);
  });

  test("records of a session use the same query count for 3 and 300 efforts", async () => {
    const countFor = async (efforts: number) => {
      const queries: string[] = [];
      const t = await createTestStore<Db>({ modules: [decidersMigrations] });
      try {
        const records = Array.from({ length: efforts }, (_, j) =>
          decisionOf(
            `e${j}`,
            {
              kind: "effort",
              mode: "standard",
              sessionId: SESSION_1,
              triggers: [{ kind: "gate", id: `m${j}` }],
            },
            new Date(Date.UTC(2026, 11, 1) + j * 1000).toISOString(),
          ),
        );
        await t.db.transaction().execute(async (trx) => {
          for (let i = 0; i < records.length; i += 50) {
            await trx
              .insertInto("decider_decisions")
              .values(records.slice(i, i + 50).map(decisionToRow))
              .execute();
          }
          const triggers = records.flatMap(triggerRows);
          for (let i = 0; i < triggers.length; i += 50) {
            await trx
              .insertInto("decider_decision_triggers")
              .values(triggers.slice(i, i + 50))
              .execute();
          }
        });
        queries.length = 0;
        const counted = t.db.withPlugin({
          transformQuery: (args) => args.node,
          transformResult: async (args) => {
            queries.push(String(args.queryId.queryId));
            return args.result;
          },
        });
        const read = await sqliteDeciderStore(counted).sessionRecords(SESSION_1, 20);
        expect(read.efforts).toHaveLength(Math.min(efforts, 20));
        return queries.length;
      } finally {
        await t.dispose();
      }
    };
    expect(await countFor(300)).toBe(await countFor(3));
  });

  test("a trigger reused in the same session maps to decision-exists", async () => {
    const sqlite = sqliteDeciderStore(store.db);
    const triggers = [{ kind: "gate" as const, id: "m1" }];
    await sqlite.insertDecision(decisionOf("d1", { sessionId: SESSION_1, triggers }));
    const result = await sqlite.insertDecision(
      decisionOf("d2", { sessionId: SESSION_1, triggers }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("decision-exists");
  });

  test("a duplicate entry row written outside the store maps to entry-exists", async () => {
    await store.db
      .insertInto("decider_entries")
      .values({
        id: "a",
        url: "u",
        model: "m",
        key_env: "K",
        timeout_ms: 1,
        enabled: 1,
        position: 0,
      })
      .execute();
    const result = await sqliteDeciderStore(store.db).insertEntry(entryOf("a", 0));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("entry-exists");
  });

  test("a decision with corrupt JSON makes the read throw naming the decision", async () => {
    const sqlite = sqliteDeciderStore(store.db);
    await sqlite.insertDecision(decisionOf("bad"));
    await store.db
      .updateTable("decider_decisions")
      .set({ failed_entries: "{not json" })
      .where("id", "=", "bad")
      .execute();
    await expect(sqlite.listDecisions(CHANGE_A)).rejects.toThrow(/decision bad/);
  });

  test("a decision with an unknown stored mode makes the read throw naming the decision", async () => {
    const sqlite = sqliteDeciderStore(store.db);
    await sqlite.insertDecision(decisionOf("odd-mode"));
    await store.db
      .updateTable("decider_decisions")
      .set({ mode: "bogus" })
      .where("id", "=", "odd-mode")
      .execute();
    await expect(sqlite.listDecisions(CHANGE_A)).rejects.toThrow(/corrupt decision odd-mode/);
  });

  test("a decision with an unknown stored kind makes the read throw naming the decision", async () => {
    const sqlite = sqliteDeciderStore(store.db);
    await sqlite.insertDecision(decisionOf("odd-kind"));
    await store.db
      .updateTable("decider_decisions")
      .set({ kind: "bogus" })
      .where("id", "=", "odd-kind")
      .execute();
    await expect(sqlite.listDecisions(CHANGE_A)).rejects.toThrow(/corrupt decision odd-kind/);
  });

  test("a stored effort with an unknown level makes the read throw naming the decision", async () => {
    const sqlite = sqliteDeciderStore(store.db);
    await sqlite.insertDecision(decisionOf("odd-level"));
    const effort = JSON.stringify({
      params: { mode: "standard", lowMax: 1, mediumMax: 2, highMax: 3, lowerMargin: 0.1 },
      level: "ultra",
      noop: false,
    });
    await store.db
      .updateTable("decider_decisions")
      .set({ effort })
      .where("id", "=", "odd-level")
      .execute();
    await expect(sqlite.listDecisions(CHANGE_A)).rejects.toThrow(/corrupt decision odd-level/);
  });

  test("a stored tier with an unknown rule makes the read throw naming the decision", async () => {
    const sqlite = sqliteDeciderStore(store.db);
    await sqlite.insertDecision(decisionOf("odd-rule"));
    const tier = JSON.stringify({
      offeredTiers: ["basic"],
      cutPoints: { mode: "standard", broadMax: 1 },
      requested: "basic",
      rule: "bogus",
    });
    await store.db
      .updateTable("decider_decisions")
      .set({ tier })
      .where("id", "=", "odd-rule")
      .execute();
    await expect(sqlite.listDecisions(CHANGE_A)).rejects.toThrow(/corrupt decision odd-rule/);
  });

  test("a stored tier that is not JSON makes the read throw naming the decision", async () => {
    const sqlite = sqliteDeciderStore(store.db);
    await sqlite.insertDecision(decisionOf("odd-tier"));
    await store.db
      .updateTable("decider_decisions")
      .set({ tier: "{not json" })
      .where("id", "=", "odd-tier")
      .execute();
    await expect(sqlite.listDecisions(CHANGE_A)).rejects.toThrow(/decision odd-tier/);
  });

  test("a corrupt tier parameter row makes the session decision return store-failed", async () => {
    const sqlite = sqliteDeciderStore(store.db);
    await sqlite.seed();
    await store.db
      .updateTable("decider_tier_params")
      .set({ broad_max: Number.POSITIVE_INFINITY })
      .where("mode", "=", "standard")
      .execute();
    const k = await buildKit({ store: sqlite, entryIds: ["A"] });
    const r = await k.list.decideSession(sessionRequest(), context(), () => rulesSession());
    expect(!r.ok && r.error.code).toBe("store-failed");
  });

  test("an unknown stored strategy makes getStrategy throw", async () => {
    await store.db.insertInto("decider_settings").values({ key: "strategy", value: "x" }).execute();
    await expect(sqliteDeciderStore(store.db).getStrategy()).rejects.toThrow(/strategy/);
  });

  test("seed writes the seed rows and keeps an edited row", async () => {
    const sqlite = sqliteDeciderStore(store.db);
    await sqlite.saveParameters({ ...defined(EFFORT_SEED[0]), lowMax: 0.5 });
    await sqlite.seed();
    expect((await sqlite.getParameters(defined(EFFORT_SEED[0]).mode))?.lowMax).toBe(0.5);
    expect(await sqlite.getParameters("premium")).toEqual(defined(EFFORT_SEED[2]));
  });

  test("the key value is never stored: entry rows hold only the variable name", async () => {
    await sqliteDeciderStore(store.db).insertEntry(entryOf("a", 0));
    const row = await store.db.selectFrom("decider_entries").selectAll().executeTakeFirstOrThrow();
    expect(Object.keys(row)).toContain("key_env");
    expect(Object.keys(row).some((k) => /secret|value|token/.test(k))).toBe(false);
  });

  test("History in one read", async () => {
    const countFor = async (entries: number) => {
      const queries: string[] = [];
      const t = await createTestStore<Db>({ modules: [decidersMigrations] });
      try {
        const sqlite = sqliteDeciderStore(t.db);
        await sqlite.commitTuning({
          entries: Array.from({ length: entries }, (_, i) =>
            historyOf(`h${i}`, {}, new Date(Date.UTC(2026, 11, 1) + i * 1000).toISOString()),
          ),
          states: [],
        });
        const counted = t.db.withPlugin({
          transformQuery: (args) => args.node,
          transformResult: async (args) => {
            queries.push(String(args.queryId.queryId));
            return args.result;
          },
        });
        const list = await sqliteDeciderStore(counted).listHistory({ mode: "standard", limit: 50 });
        expect(list.length).toBe(Math.min(entries, 50));
        return queries.length;
      } finally {
        await t.dispose();
      }
    };
    expect(await countFor(5)).toBe(1);
    expect(await countFor(500)).toBe(1);
  });

  test("a stored policy missing a field is corrupt", async () => {
    const { window: _w, ...partial } = POLICY_SEED;
    await store.db
      .insertInto("decider_tuning_policy")
      .values({ id: 1, policy: JSON.stringify(partial) })
      .execute();
    await expect(sqliteDeciderStore(store.db).getPolicy()).rejects.toThrow(/corrupt tuning policy/);
  });

  test("a corrupt history row names its table", async () => {
    const sqlite = sqliteDeciderStore(store.db);
    await sqlite.commitTuning({ entries: [historyOf("h1")], states: [] });
    await store.db
      .updateTable("decider_tuning_history")
      .set({ to_value: "{not json" })
      .where("id", "=", "h1")
      .execute();
    await expect(sqlite.listHistory({ limit: 5 })).rejects.toThrow(/corrupt tuning history h1/);
  });

  test("a corrupt target and state row throw naming the table", async () => {
    await store.db
      .insertInto("decider_tuning_targets")
      .values({
        mode: "standard",
        kind: "effort",
        shares: '{"low":1}',
        set_at: "2026-12-12T00:00:00.000Z",
      })
      .execute();
    await store.db
      .insertInto("decider_tuning_state")
      .values({ parameter: "tier-cuts", mode: "standard", state: '{"lastChangeAt":"yesterday"}' })
      .execute();
    const sqlite = sqliteDeciderStore(store.db);
    await expect(sqlite.getTargets()).rejects.toThrow(/corrupt tuning target standard effort/);
    await expect(sqlite.getTuningStates()).rejects.toThrow(
      /corrupt tuning state tier-cuts standard/,
    );
  });
});
