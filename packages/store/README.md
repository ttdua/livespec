# @livespec/store

SQLite store for livespec modules: Kysely over `bun:sqlite`, per-module migrations, unit-of-work transactions and a transactional effects outbox.

Import the runtime API from `@livespec/store`; import `createTestStore` from `@livespec/store/testing` in tests only.

## Declare a module

Each module exports its migrations and its table interface. Migration names follow `<12-digit timestamp>_<module>_<snake_case>`, for example `202601010000_items_create_items`.

```ts
import type { ModuleMigrations } from "@livespec/store";
import type { Generated } from "kysely";

export interface ItemTables {
  items: { id: Generated<number>; name: string };
}

export const itemsModule: ModuleMigrations = {
  module: "items",
  migrations: {
    "202601010000_items_create_items": {
      up: (db) =>
        db.schema
          .createTable("items")
          .addColumn("id", "integer", (c) => c.primaryKey().autoIncrement())
          .addColumn("name", "text", (c) => c.notNull())
          .execute(),
    },
  },
};
```

## Compose the database

The application composes `OutboxTables` with its module tables, opens the store once and runs migrations at startup.

```ts
import {
  migrateToLatest,
  openStore,
  storeMigrations,
  type Clock,
  type OutboxTables,
} from "@livespec/store";

type Database = OutboxTables & ItemTables;

const clock: Clock = { now: () => new Date() };
const db = openStore<Database>("data/app.sqlite");
await migrateToLatest(db, [storeMigrations, itemsModule]);
```

`storeMigrations` always runs; module migrations run in global name order. `migrateToLatest` validates every name first and rejects malformed, mismatched or duplicate names before running anything.

## Write with a unit of work

`transact` runs the work in one immediate transaction. Writes, recorded events and effects are committed together or rolled back together. Results are returned only after commit.

```ts
import { transact, type UnitOfWork } from "@livespec/store";

type ItemAdded = { type: "item-added" };

const result = await transact(db, clock, async (uow: UnitOfWork<Database, ItemAdded>) => {
  await uow.trx.insertInto("items").values({ name: "a" }).execute();
  uow.recordEvent({ type: "item-added" });
  await uow.enqueueEffect({
    kind: "notify",
    idempotencyKey: "item-added:1",
    payload: { name: "a" },
  });
  return 1;
});
// result: { value: 1, events: [{ type: "item-added" }], enqueuedEffects: [...] }
```

Annotate the unit parameter (or pass `E` explicitly); otherwise the event type infers as `unknown`.

### One-connection rule

The store has one connection. Inside a unit, use only `uow.trx`. Never call `transact` or the outer `db` from inside a unit: the query waits on the open transaction and deadlocks.

## Run effects

Register a handler per effect `kind`, then create a dispatcher. Call `start()` once at startup; it recovers interrupted effects and runs due ones. After a commit whose `enqueuedEffects` is non-empty, call `wake()`.

```ts
import { createEffectDispatcher } from "@livespec/store";

const dispatcher = createEffectDispatcher({
  db,
  clock,
  handlers: {
    notify: async ({ idempotencyKey, payload }) => {
      // Send to the external system with idempotencyKey; validate payload first.
    },
  },
  onFailed: (effect) => console.error("effect failed", effect),
  onError: (error) => console.error("dispatcher error", error),
});

await dispatcher.start();

const result = await transact(db, clock, async (uow) => {
  /* ... */
});
if (result.enqueuedEffects.length > 0) await dispatcher.wake();
```

`wake()` never rejects and resolves immediately when stopped, so it can be ignored. Call `stop()` on shutdown.

### At-least-once delivery

An effect may run more than once, for example when the process stops after the external call and before the row is marked `done`. Pass `idempotencyKey` to the external system so it can deduplicate, and validate `payload` (typed `unknown`) before use.

After three failures in a row an effect becomes `failed`, is reported through `onFailed`, and is not retried until `dispatcher.retryFailed(id)`. Inside a unit, `uow.rearmEffect` makes a stored effect that is not pending, `failed` or `done` included, pending and due now under the same `idempotencyKey`.

## Test

```ts
import { createTestStore } from "@livespec/store/testing";

await using store = await createTestStore<Database>({ modules: [itemsModule] });
// store.db is migrated; the temporary directory is removed when the block ends.
```
