import { describe, expect, test } from "bun:test";
import { sql } from "kysely";
import { migrateToLatest, storeMigrations, type OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { InMemoryEventBus, ManualClock, SequentialIdGenerator } from "@livespec/contracts/fakes";
import { ok } from "@livespec/contracts";
import { githubAccount } from "../../src/domain/account.ts";
import { createKnownTokens } from "../../src/domain/known-tokens.ts";
import { createScopeCheck } from "../../src/services/scope-check.ts";
import { createTokenSource } from "../../src/services/token-source.ts";
import {
  FakeGhCli,
  FakeGiteaProbe,
  FakeGithubScopes,
  FakeTeaLogins,
  recordingLogger,
} from "../testing.ts";
import { connectionRepositoryContract } from "../repository-contract.ts";
import { createConnectionRepository } from "../../src/store/connection-repository.ts";
import { forgeMigrations, type ForgeTables } from "../../src/store/schema.ts";

describe("Kysely ConnectionRepository", () => {
  connectionRepositoryContract(async () => {
    const store = await createTestStore<ForgeTables & OutboxTables>({
      modules: [forgeMigrations],
    });
    return {
      repo: createConnectionRepository(store.db),
      [Symbol.asyncDispose]: () => store.dispose(),
    };
  });

  test("a stored connection with an unknown forge is refused, naming the connection", async () => {
    const store = await createTestStore<ForgeTables & OutboxTables>({
      modules: [forgeMigrations],
    });
    try {
      await sql`pragma ignore_check_constraints = on`.execute(store.db);
      await sql`
        insert into forge_connections (ref, forge, host, user, created_at)
        values ('bogus:h:u', 'bogus', 'h', 'u', 0)
      `.execute(store.db);
      const repo = createConnectionRepository(store.db);
      await expect(repo.list()).rejects.toThrow(
        "corrupt forge_connections bogus:h:u: unknown forge bogus",
      );
      await expect(repo.get("bogus:h:u")).rejects.toThrow(
        "corrupt forge_connections bogus:h:u: unknown forge bogus",
      );
    } finally {
      await store.dispose();
    }
  });
});

// Every other module migration at the time of writing; the scope-report migration must run
// after all of them on a database that already applied them.
const OTHER_MODULE_MIGRATIONS = [
  "202612070000_store_create_effects",
  "202612080000_projects_create_tables",
  "202612080100_docs_create_tables",
  "202612080100_inputs_create_tables",
  "202612090000_references_create_tables",
  "202612100000_pools_create_tables",
  "202612100100_usage_create_tables",
  "202612110000_mcp_create_tables",
  "202612110000_skills_create_tables",
  "202612110100_verify_create_runs",
  "202612120000_dialogs_create_drafts",
  "202612150000_mcplibrary_create_tables",
];

describe("forge migration", () => {
  test("scope report migration sorts after every other module migration", () => {
    const name = "202612160000_forge_add_scope_report";
    expect(Object.keys(forgeMigrations.migrations)).toContain(name);
    for (const other of OTHER_MODULE_MIGRATIONS) expect(name > other).toBe(true);
  });

  test("corrupt stored report lists without scope", async () => {
    await using store = await createTestStore<ForgeTables & OutboxTables>({
      modules: [forgeMigrations],
    });
    await sql`
      insert into forge_connections (ref, forge, host, user, created_at, scope_report, scope_checked_at)
      values ('github:github.com:a', 'github', 'github.com', 'a', 1, 'not json', 2)
    `.execute(store.db);
    const [row] = await createConnectionRepository(store.db).list();
    expect(row?.user).toBe("a");
    expect(row !== undefined && "scope" in row).toBe(false);
  });

  test("scope report check rejects a half-set pair", async () => {
    await using store = await createTestStore({ modules: [forgeMigrations] });
    const half = sql`
      insert into forge_connections (ref, forge, host, user, created_at, scope_report)
      values ('r', 'github', 'h', 'u', 1, '{}')
    `.execute(store.db);
    await expect(half).rejects.toThrow();
  });

  test("forge migration runs on an existing database", async () => {
    await using store = await createTestStore({ modules: [] });
    await migrateToLatest(store.db, [storeMigrations]);
    const applied = await migrateToLatest(store.db, [storeMigrations, forgeMigrations]);
    expect(applied).toEqual([
      "202612070100_forge_create_connections",
      "202612160000_forge_add_scope_report",
    ]);
  });

  test("forge_connections has no token column", async () => {
    await using store = await createTestStore({ modules: [forgeMigrations] });
    const { rows } = await sql<{ name: string }>`pragma table_info(forge_connections)`.execute(
      store.db,
    );
    expect(rows.map((r) => r.name).toSorted()).toEqual(
      [
        "base_url",
        "created_at",
        "forge",
        "host",
        "ref",
        "scope_checked_at",
        "scope_report",
        "tea_login",
        "user",
      ].toSorted(),
    );
  });
});

describe("token never reaches the database", () => {
  test("a real scope check leaves the token in no column", async () => {
    await using store = await createTestStore<ForgeTables & OutboxTables>({
      modules: [forgeMigrations],
    });
    const repo = createConnectionRepository(store.db);
    const at = new Date("2026-12-07T00:00:00Z");
    const conn = { ...githubAccount({ host: "github.com", user: "bob" }), connectedAt: at };
    await repo.add(conn);
    const gh = new FakeGhCli();
    gh.setToken("github.com", "bob", "tok-secret-xyz");
    const githubScopes = new FakeGithubScopes();
    githubScopes.set("github.com", ok(["repo"]));
    const clock = new ManualClock(at);
    const { logger } = recordingLogger();
    const check = createScopeCheck({
      tokens: createTokenSource({
        gh,
        tea: new FakeTeaLogins(),
        clock,
        logger,
        knownTokens: createKnownTokens(),
      }),
      githubScopes,
      giteaProbe: new FakeGiteaProbe(),
      logger,
      repo,
      clock,
      bus: new InMemoryEventBus(),
      ids: new SequentialIdGenerator(),
    });
    expect((await check.check(conn)).ok).toBe(true);
    expect(githubScopes.calls).toEqual([["github.com", "tok-secret-xyz"]]);
    const rows = await sql<Record<string, unknown>>`select * from forge_connections`.execute(
      store.db,
    );
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0]?.scope_report).toBeString();
    expect(JSON.stringify(rows.rows)).not.toContain("tok-secret");
  });
});
