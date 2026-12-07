import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Kysely } from "kysely";
import { openStore } from "./connection";
import { migrateToLatest, type ModuleMigrations } from "./migrations";
import { storeMigrations, type OutboxTables } from "./outbox/schema";

/** A migrated store in a temporary directory; `dispose` closes it and deletes the directory. */
export interface TestStore<DB> extends AsyncDisposable {
  readonly db: Kysely<DB>;
  readonly path: string;
  dispose(): Promise<void>;
}

/** Creates an isolated store with `storeMigrations` and the given modules applied. */
export async function createTestStore<DB extends OutboxTables>(options?: {
  modules?: readonly ModuleMigrations[];
}): Promise<TestStore<DB>> {
  const dir = await mkdtemp(join(tmpdir(), "livespec-store-"));
  const path = join(dir, "store.sqlite");
  const db = openStore<DB>(path);
  let disposal: Promise<void> | undefined;
  const dispose = (): Promise<void> => {
    disposal ??= (async () => {
      try {
        await db.destroy();
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    })();
    return disposal;
  };
  try {
    await migrateToLatest(db, [storeMigrations, ...(options?.modules ?? [])]);
  } catch (error) {
    await dispose();
    throw error;
  }
  return { db, path, dispose, [Symbol.asyncDispose]: dispose };
}
