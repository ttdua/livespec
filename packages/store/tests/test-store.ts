import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Kysely } from "kysely";
import { openStore } from "../src/connection";
import { migrateToLatest, type ModuleMigrations } from "../src/migrations";
import { storeMigrations, type OutboxTables } from "../src/outbox/schema";

/** A migrated store in a temporary directory; `dispose` closes it and deletes the directory. */
export interface TestStore<DB> extends AsyncDisposable {
  readonly db: Kysely<DB>;
  readonly path: string;
  dispose(): Promise<void>;
}

/** Internal: creates a test store inside `baseDir`; `createTestStore` passes `tmpdir()`. */
export async function createTestStoreIn<DB extends OutboxTables>(
  baseDir: string,
  modules: readonly ModuleMigrations[],
): Promise<TestStore<DB>> {
  const dir = await mkdtemp(join(baseDir, "livespec-store-"));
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
    await migrateToLatest(db, [storeMigrations, ...modules]);
  } catch (error) {
    await dispose().catch(() => undefined); // keep the migration error
    throw error;
  }
  return { db, path, dispose, [Symbol.asyncDispose]: dispose };
}
