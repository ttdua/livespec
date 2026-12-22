import { tmpdir } from "node:os";
import type { ModuleMigrations } from "../src/migrations";
import type { OutboxTables } from "../src/outbox/schema";
import { createTestStoreIn, type TestStore } from "../src/test-store";

export type { TestStore };

/** Creates an isolated store with `storeMigrations` and the given modules applied. */
export function createTestStore<DB extends OutboxTables>(options?: {
  modules?: readonly ModuleMigrations[];
}): Promise<TestStore<DB>> {
  return createTestStoreIn<DB>(tmpdir(), options?.modules ?? []);
}
