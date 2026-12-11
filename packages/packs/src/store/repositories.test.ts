import { describe, expect, test } from "bun:test";
import { openStore, type OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { InMemoryPackRepository } from "../fakes/repositories.ts";
import {
  describePackRepositoryContract,
  packOf,
  versionOf,
} from "../testing/repository-contract.ts";
import { sqliteRepository } from "./pack-repository.ts";
import { packsMigrations } from "./migrations.ts";
import type { PacksTables } from "./schema.ts";

type DB = OutboxTables & PacksTables;

describePackRepositoryContract("in-memory", async () => ({
  repo: new InMemoryPackRepository(),
  dispose: async () => {},
}));

describePackRepositoryContract("sqlite", async () => {
  const store = await createTestStore<DB>({ modules: [packsMigrations] });
  return { repo: sqliteRepository(store.db), dispose: () => store.dispose() };
});

describe("sqlite specifics", () => {
  test("versions survive restart", async () => {
    const store = await createTestStore<DB>({ modules: [packsMigrations] });
    try {
      await sqliteRepository(store.db).insertPack(packOf("p1"));
      await sqliteRepository(store.db).insertVersion(versionOf("v1", "p1", 1));
      const reopened = openStore<DB>(store.path);
      try {
        expect(await sqliteRepository(reopened).version("v1")).toEqual(versionOf("v1", "p1", 1));
      } finally {
        await reopened.destroy();
      }
    } finally {
      await store.dispose();
    }
  });
});
