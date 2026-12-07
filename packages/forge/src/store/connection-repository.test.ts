import { describe, expect, test } from "bun:test";
import { sql } from "kysely";
import { migrateToLatest, storeMigrations, type OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { connectionRepositoryContract } from "../../test/repository-contract.ts";
import { createConnectionRepository } from "./connection-repository.ts";
import { forgeMigrations, type ForgeTables } from "./schema.ts";

describe("Kysely ConnectionRepository", () => {
  connectionRepositoryContract(async () => {
    const store = await createTestStore<ForgeTables & OutboxTables>({
      modules: [forgeMigrations],
    });
    return { repo: createConnectionRepository(store.db), [Symbol.asyncDispose]: store.dispose };
  });
});

describe("forge migration", () => {
  test("forge migration runs on an existing database", async () => {
    await using store = await createTestStore({ modules: [] });
    await migrateToLatest(store.db, [storeMigrations]);
    const applied = await migrateToLatest(store.db, [storeMigrations, forgeMigrations]);
    expect(applied).toEqual(["202612070100_forge_create_connections"]);
  });

  test("forge_connections has no token column", async () => {
    await using store = await createTestStore({ modules: [forgeMigrations] });
    const { rows } = await sql<{ name: string }>`pragma table_info(forge_connections)`.execute(
      store.db,
    );
    expect(rows.map((r) => r.name).sort()).toEqual(
      ["base_url", "created_at", "forge", "host", "ref", "tea_login", "user"].sort(),
    );
  });
});
