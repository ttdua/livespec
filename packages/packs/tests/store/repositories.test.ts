import { describe, expect, test } from "bun:test";
import { openStore, type OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import type { KyselyPlugin } from "kysely";
import { InMemoryPackRepository } from "../fakes/repositories.ts";
import {
  describePackRepositoryContract,
  packOf,
  versionOf,
} from "../testing/repository-contract.ts";
import { sqliteRepository } from "../../src/store/pack-repository.ts";
import { packsMigrations } from "../../src/store/migrations.ts";
import type { PacksTables } from "../../src/store/schema.ts";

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

  test("flows of no id makes no query", async () => {
    const store = await createTestStore<DB>({ modules: [packsMigrations] });
    try {
      let queries = 0;
      const plugin: KyselyPlugin = {
        transformQuery: (args) => {
          queries += 1;
          return args.node;
        },
        transformResult: async (args) => args.result,
      };
      const repo = sqliteRepository(store.db.withPlugin(plugin));
      expect(await repo.flows([])).toEqual([]);
      expect(queries).toBe(0);
    } finally {
      await store.dispose();
    }
  });
});

describe("corrupt stored values", () => {
  test("a bad pack source names the pack", async () => {
    const store = await createTestStore<DB>({ modules: [packsMigrations] });
    try {
      const repo = sqliteRepository(store.db);
      await repo.insertPack(packOf("p1"));
      await store.db
        .updateTable("workflow_pack")
        .set({ source: JSON.stringify({ kind: "svn" }) })
        .where("id", "=", "p1")
        .execute();
      await expect(repo.list()).rejects.toThrow(/corrupt workflow_pack p1 source/);
    } finally {
      await store.dispose();
    }
  });

  test("a bad version manifest or skills column names the version", async () => {
    const store = await createTestStore<DB>({ modules: [packsMigrations] });
    try {
      const repo = sqliteRepository(store.db);
      await repo.insertPack(packOf("p1"));
      await repo.insertVersion(versionOf("v1", "p1", 1));
      const set = (values: { manifest?: string; skills?: string }) =>
        store.db.updateTable("workflow_pack_version").set(values).where("id", "=", "v1").execute();
      await set({ manifest: "[]" });
      await expect(repo.version("v1")).rejects.toThrow(/corrupt workflow_pack_version v1 manifest/);
      await set({ manifest: JSON.stringify(versionOf("v1", "p1", 1).manifest), skills: "{" });
      await expect(repo.version("v1")).rejects.toThrow(/corrupt workflow_pack_version v1 skills/);
    } finally {
      await store.dispose();
    }
  });
});
