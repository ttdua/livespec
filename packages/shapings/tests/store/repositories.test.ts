import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { migrateToLatest, openStore, storeMigrations } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { inMemoryShapingRepositories } from "../fakes/repository.ts";
import {
  ACTIVE,
  describeShapingRepositoryContract,
  shapingOf,
} from "../testing/repository-contract.ts";
import {
  shapingsMigrations,
  sqliteShapingRepositories,
  type ShapingsDb,
} from "../../src/store/index.ts";

describeShapingRepositoryContract("sqlite", async () => {
  const store = await createTestStore<ShapingsDb>({ modules: [shapingsMigrations] });
  return { repo: sqliteShapingRepositories(store.db), close: () => store.dispose() };
});

describeShapingRepositoryContract("in-memory", async () => ({
  repo: inMemoryShapingRepositories()(),
  close: async () => {},
}));

describe("sqlite specifics", () => {
  test("restart keeps the Shaping, its rows and the version", async () => {
    const store = await createTestStore<ShapingsDb>({ modules: [shapingsMigrations] });
    try {
      const repo = sqliteShapingRepositories(store.db);
      const shaping = shapingOf("a", { state: ACTIVE });
      await repo.insert(shaping, [
        { kind: "reference", ref: "docs/x.md", version: "1", seq: 1, addedAt: new Date(5) },
      ]);
      await repo.putRelated(shaping.id, [{ number: 4, title: "t", state: "closed", reason: "r" }]);
      await repo.bumpVersion(shaping.projectId);
      const reopened = openStore<ShapingsDb>(store.path);
      try {
        await migrateToLatest(reopened, [storeMigrations, shapingsMigrations]);
        const again = sqliteShapingRepositories(reopened);
        expect(await again.get(shaping.id)).toEqual(shaping);
        expect((await again.sources(shaping.id)).map((s) => s.kind)).toEqual(["reference"]);
        expect(await again.related(shaping.id)).toHaveLength(1);
        expect(await again.version(shaping.projectId)).toBe(1);
      } finally {
        await reopened.destroy();
      }
    } finally {
      await store.dispose();
    }
  });

  test("batch reads issue one query per table", async () => {
    const store = await createTestStore<ShapingsDb>({ modules: [shapingsMigrations] });
    const queries: string[] = [];
    try {
      const repo = sqliteShapingRepositories(store.db);
      for (const raw of ["a", "b", "c"]) await repo.insert(shapingOf(raw), []);
      const ids = ["a", "b", "c"].map((raw) => idOf("shaping", raw));
      const logged = store.db.withPlugin({
        transformQuery: (args) => {
          queries.push(args.node.kind);
          return args.node;
        },
        transformResult: async (args) => args.result,
      });
      const counting = sqliteShapingRepositories(logged);
      await counting.sourcesOf(ids);
      await counting.relatedCounts(ids);
      await counting.findingCounts(ids);
      expect(queries).toEqual(["SelectQueryNode", "SelectQueryNode", "SelectQueryNode"]);
    } finally {
      await store.dispose();
    }
  });

  test("a corrupt stage makes the read throw naming the Shaping", async () => {
    const store = await createTestStore<ShapingsDb>({ modules: [shapingsMigrations] });
    try {
      const repo = sqliteShapingRepositories(store.db);
      await repo.insert(shapingOf("a"), []);
      await store.db.updateTable("shaping").set({ stage: "weird" }).execute();
      await expect(repo.get(idOf("shaping", "a"))).rejects.toThrow("shaping a");
    } finally {
      await store.dispose();
    }
  });

  test("a corrupt brief makes the read throw naming the Shaping", async () => {
    const store = await createTestStore<ShapingsDb>({ modules: [shapingsMigrations] });
    try {
      const repo = sqliteShapingRepositories(store.db);
      await repo.insert(shapingOf("a"), []);
      await store.db.updateTable("shaping").set({ brief: '{"decisions":1}' }).execute();
      await expect(repo.get(idOf("shaping", "a"))).rejects.toThrow("shaping a");
    } finally {
      await store.dispose();
    }
  });
});
