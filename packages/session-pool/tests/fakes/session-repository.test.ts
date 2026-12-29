import type { OutboxTables } from "@livespec/store";
import { createTestStore } from "@livespec/store/testing";
import type { SessionsTables } from "../../src/store/schema.ts";
import { describeSessionRepositoryContract } from "../testing/index.ts";
import { inMemorySessionRepository } from "./session-repository.ts";

describeSessionRepositoryContract("in-memory", async () => {
  const store = await createTestStore<OutboxTables & SessionsTables>({ modules: [] });
  return { repo: inMemorySessionRepository(), trx: store.db, dispose: () => store.dispose() };
});
