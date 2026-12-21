import { expect, test } from "bun:test";

// Type-only exports have no runtime value; typecheck covers them.
test("index exports exactly the runtime names of @livespec/store", async () => {
  const names = Object.keys(await import("./index")).toSorted();
  expect(names).toEqual(
    [
      "DEFAULT_BACKOFF",
      "MAX_CONSECUTIVE_FAILURES",
      "MigrationNameError",
      "attachCommitListener",
      "attachProjectors",
      "backoffDelayMs",
      "createEffectDispatcher",
      "enqueueEffect",
      "migrateToLatest",
      "openStore",
      "parseStoredJson",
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
