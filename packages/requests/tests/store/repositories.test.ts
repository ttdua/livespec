import { describe, expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { migrateToLatest, openStore, storeMigrations, type OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { inMemoryRequestRepositories } from "../fakes/repository.ts";
import {
  describeRequestRepositoryContract,
  requestOf,
  roundOf,
} from "../testing/repository-contract.ts";
import {
  requestsMigrations,
  sqliteRequestRepositories,
  type RequestsTables,
} from "../../src/store/index.ts";

type Db = OutboxTables & RequestsTables;

describeRequestRepositoryContract("sqlite", async () => {
  const store = await createTestStore<Db>({ modules: [requestsMigrations] });
  return { repo: sqliteRequestRepositories(store.db), dispose: () => store.dispose() };
});

describeRequestRepositoryContract("in-memory", async () => ({
  repo: inMemoryRequestRepositories()(),
  dispose: async () => {},
}));

describe("sqlite specifics", () => {
  test("restart keeps requests, rounds and thread", async () => {
    const store = await createTestStore<Db>({ modules: [requestsMigrations] });
    try {
      const repo = sqliteRequestRepositories(store.db);
      const request = requestOf("a");
      await repo.insert(request, roundOf());
      await repo.appendMessage(request.id, { author: "agent", text: "hi", at: new Date(3) });
      const reopened = openStore<Db>(store.path);
      try {
        await migrateToLatest(reopened, [storeMigrations, requestsMigrations]);
        const again = sqliteRequestRepositories(reopened);
        expect(await again.get(request.id)).toEqual(request);
        expect(await again.rounds(request.id)).toEqual([roundOf()]);
        expect((await again.thread(request.id))[0]?.text).toBe("hi");
      } finally {
        await reopened.destroy();
      }
    } finally {
      await store.dispose();
    }
  });

  test("flag columns follow the state on insert and save", async () => {
    const store = await createTestStore<Db>({ modules: [requestsMigrations] });
    try {
      const repo = sqliteRequestRepositories(store.db);
      const request = requestOf("a");
      await repo.insert(request, roundOf());
      const flags = () =>
        store.db
          .selectFrom("request")
          .select(["is_open", "awaiting_revision", "blocking"])
          .executeTakeFirstOrThrow();
      expect(await flags()).toEqual({ is_open: 1, awaiting_revision: 0, blocking: 1 });
      await repo.save(
        { ...request, version: 2, state: { stage: "open", awaitingRevision: true } },
        1,
      );
      expect(await flags()).toEqual({ is_open: 1, awaiting_revision: 1, blocking: 1 });
      await repo.save(
        { ...request, version: 3, state: { stage: "withdrawn", reason: "r", at: new Date(1) } },
        2,
      );
      expect(await flags()).toEqual({ is_open: 0, awaiting_revision: 0, blocking: 1 });
    } finally {
      await store.dispose();
    }
  });

  test("a corrupt kind makes the read throw naming the request", async () => {
    const store = await createTestStore<Db>({ modules: [requestsMigrations] });
    try {
      const repo = sqliteRequestRepositories(store.db);
      await repo.insert(requestOf("a"), roundOf());
      await store.db.updateTable("request").set({ kind: "bogus" }).execute();
      await expect(repo.get(idOf("request", "a"))).rejects.toThrow("corrupt kind for request a");
    } finally {
      await store.dispose();
    }
  });
});
