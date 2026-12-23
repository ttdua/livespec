import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { openStore, storeMigrations, migrateToLatest, type OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { inMemoryChangeRepositories } from "../fakes/repository.ts";
import {
  changeOf,
  describeChangeRepositoryContract,
  STARTED,
} from "../testing/repository-contract.ts";
import {
  changesMigrations,
  sqliteChangeRepositories,
  type ChangesTables,
} from "../../src/store/index.ts";

type Db = OutboxTables & ChangesTables;

describeChangeRepositoryContract("sqlite", async () => {
  const store = await createTestStore<Db>({ modules: [changesMigrations] });
  return { repo: sqliteChangeRepositories(store.db), dispose: () => store.dispose() };
});

describeChangeRepositoryContract("in-memory", async () => ({
  repo: inMemoryChangeRepositories()(),
  dispose: async () => {},
}));

describe("sqlite specifics", () => {
  test("restart keeps the changes", async () => {
    const store = await createTestStore<Db>({ modules: [changesMigrations] });
    try {
      const change = changeOf("a", "alpha", { state: STARTED, dependsOn: [idOf("change", "z")] });
      await sqliteChangeRepositories(store.db).insert(change);
      const reopened = openStore<Db>(store.path);
      try {
        await migrateToLatest(reopened, [storeMigrations, changesMigrations]);
        expect(await sqliteChangeRepositories(reopened).get(change.id)).toEqual(change);
      } finally {
        await reopened.destroy();
      }
    } finally {
      await store.dispose();
    }
  });

  test("a corrupt priority makes the read throw naming the change", async () => {
    const store = await createTestStore<Db>({ modules: [changesMigrations] });
    try {
      const repo = sqliteChangeRepositories(store.db);
      await repo.insert(changeOf("a", "alpha"));
      await store.db.updateTable("change").set({ priority: "someday" }).execute();
      await expect(repo.get(idOf("change", "a"))).rejects.toThrow("corrupt priority for change a");
    } finally {
      await store.dispose();
    }
  });

  test("a corrupt step kind makes the timeline read throw naming the change", async () => {
    const store = await createTestStore<Db>({ modules: [changesMigrations] });
    try {
      const repo = sqliteChangeRepositories(store.db);
      const change = changeOf("a", "alpha");
      await repo.insert(change);
      await repo.appendSteps([
        { changeId: change.id, seq: 1, kind: "created", at: new Date(1), actor: "user" },
      ]);
      await store.db.updateTable("change_step").set({ kind: "exploded" }).execute();
      await expect(repo.timeline(change.id)).rejects.toThrow("change a");
    } finally {
      await store.dispose();
    }
  });

  test("a corrupt stored state makes the read throw naming the change", async () => {
    const store = await createTestStore<Db>({ modules: [changesMigrations] });
    try {
      const repo = sqliteChangeRepositories(store.db);
      await repo.insert(changeOf("a", "alpha"));
      await store.db.updateTable("change").set({ state: '{"stage":"weird"}' }).execute();
      await expect(repo.get(idOf("change", "a"))).rejects.toThrow(/change a/);
      await expect(repo.byProject(idOf("project", "p1"))).rejects.toThrow(/change a/);
    } finally {
      await store.dispose();
    }
  });
  test("a corrupt stored project id makes the read throw naming the change", async () => {
    const store = await createTestStore<Db>({ modules: [changesMigrations] });
    try {
      const repo = sqliteChangeRepositories(store.db);
      await repo.insert(changeOf("a", "alpha"));
      await store.db.updateTable("change").set({ project_id: "bad id" }).execute();
      await expect(repo.get(idOf("change", "a"))).rejects.toThrow(
        "corrupt change a: invalid project id",
      );
    } finally {
      await store.dispose();
    }
  });
});
