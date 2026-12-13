import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import { describeSessionRepositoryContract } from "../testing/index.ts";
import { sessionsMigrations } from "./migrations.ts";
import { sqliteSessionRepository } from "./session-repository.ts";
import type { SessionsTables } from "./schema.ts";

describeSessionRepositoryContract("SQLite", async () => {
  const store = await createTestStore<OutboxTables & SessionsTables>({
    modules: [sessionsMigrations],
  });
  return { repo: sqliteSessionRepository(store.db), dispose: () => store.dispose() };
});
