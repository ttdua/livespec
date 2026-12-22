import { expect, test } from "bun:test";

// Type-only exports have no runtime value; typecheck covers them.
test("index exports exactly the runtime names of @livespec/store", async () => {
  const names = Object.keys(await import("../src/index")).toSorted();
  expect(names).toEqual(
    [
      "DEFAULT_BACKOFF",
      "MAX_CONSECUTIVE_FAILURES",
      "MigrationNameError",
      "OUTBOX_RETENTION_INTERVAL_MS",
      "attachCommitListener",
      "attachProjectors",
      "backoffDelayMs",
      "createEffectDispatcher",
      "createOutboxRetention",
      "enqueueEffect",
      "listFailedEffects",
      "migrateToLatest",
      "openStore",
      "parseStoredJson",
      "pruneDoneEffects",
      "storedId",
      "storeMigrations",
      "transact",
      "validateMigrationNames",
    ].toSorted(),
  );
});

test("testing entry exports exactly createTestStore", async () => {
  expect(Object.keys(await import("./testing")).toSorted()).toEqual(["createTestStore"]);
});
