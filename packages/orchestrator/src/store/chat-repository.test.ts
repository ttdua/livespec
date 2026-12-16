import { expect, test } from "bun:test";
import { idOf } from "@livespec/contracts";
import { migrateToLatest, openStore, storeMigrations } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { describeChatStoreContract, newMessage } from "../testing/repository-contract.ts";
import { sqliteChatStore } from "./chat-repository.ts";
import { orchestratorMigrations } from "./migrations.ts";
import type { OrchestratorDb } from "./schema.ts";

describeChatStoreContract("sqlite", async () => {
  const store = await createTestStore<OrchestratorDb>({ modules: [orchestratorMigrations] });
  return { store: sqliteChatStore(store.db), dispose: () => store.dispose() };
});

test("a page runs two queries, and a restart keeps messages", async () => {
  const store = await createTestStore<OrchestratorDb>({ modules: [orchestratorMigrations] });
  try {
    let queries = 0;
    const db = store.db.withPlugin({
      transformQuery: (a) => {
        queries += 1;
        return a.node;
      },
      transformResult: async (a) => a.result,
    });
    const chat = sqliteChatStore(db);
    for (let i = 1; i <= 5; i++) {
      await chat.insert(
        newMessage(`k${i}`, { references: [{ kind: "change", id: "c1", version: 1 }] }),
      );
    }
    queries = 0;
    expect(await chat.page(idOf("project", "p1"), { limit: 20 })).toHaveLength(5);
    expect(queries).toBe(2);
    const reopened = openStore<OrchestratorDb>(store.path);
    try {
      await migrateToLatest(reopened, [storeMigrations, orchestratorMigrations]);
      expect(await sqliteChatStore(reopened).get(idOf("project", "p1"), "msg-3")).toBeDefined();
    } finally {
      await reopened.destroy();
    }
  } finally {
    await store.dispose();
  }
});
