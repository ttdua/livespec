## Context

`repo-scaffold` provides the Bun workspace (`packages/*`, exact pins, `bun run check`). No package touches a database yet. The `spike/bun-binary` branch proved the stack: Kysely 0.29.9 with `kysely-bun-sqlite-dialect` 1.0.0, `Migrator` imported from `kysely/migration`, and pi-durable 1.8.0 opening the same WAL file through Bun's `node:sqlite` (`openNodeSqliteStorage(path, { prefix: "pi_" })`). A probe for this design confirmed: the dialect accepts `transactionBehavior: "immediate"`; `Kysely<A & B>` is assignable to `Kysely<A>`; Kysely rejects a nested `transaction()` call on a `Transaction`; pi-durable creates `pi_*` tables next to application tables, and its storage and harness both expose `close()`.

The app ships as one compiled binary (D9), so nothing can be read from a migrations folder at runtime. `domain-contracts` (#18) is not merged; this package must not import it.

## Goals / Non-Goals

**Goals:**
- One `@livespec/store` package that owns the connection, migrations, transactions and the effects outbox.
- Later modules add tables and migrations and write transactionally without editing this package.
- Effects are crash-safe: never run when rolled back, never lost when committed.
- Fast, isolated tests with a temporary database each.

**Non-Goals:**
- Domain tables, repositories or aggregates of other modules.
- An event bus, event catalog or publishing of events (`domain-contracts` and consumers).
- pi-durable runtime wiring (`orchestrator`); app-data directory resolution and daemon startup (later `app-shell` work).
- Parallel effect execution, multiple processes sharing one outbox, a UI for failed effects.

## Decisions

### D-1 Package and layout
`packages/store` as `@livespec/store`, split by responsibility: `connection.ts` (open, pragmas, close), `migrations.ts` (module migration sets, composition, running), `transaction.ts` (unit of work), `outbox/` (`schema.ts`, `enqueue.ts`, `backoff.ts` pure, `effect-queue.ts` row reads and state transitions, `effect-runner.ts` handler invocation and failure recording, `dispatch-loop.ts` start/wake/stop state, `effect-dispatcher.ts` composing the two), `testing.ts`. Entry points: `@livespec/store` and `@livespec/store/testing`. Public API is the contract later changes depend on (shape in plan.md `Contracts`).

### D-2 Connection settings
Open `bun:sqlite` with `create: true` and run `journal_mode = WAL`, `foreign_keys = ON`, `busy_timeout = 5000` on the raw handle before Kysely sees it, so the settings hold before any query. Transactions use `transactionBehavior: "immediate"`: in WAL a deferred transaction that reads then writes can fail with `SQLITE_BUSY` on lock upgrade, and pi-durable is a second writer on the same file. `close()` destroys Kysely, which closes the handle. Alternative rejected: setting pragmas in `onCreateConnection` (async, runs on first query; harder to guarantee ordering and to test).

### D-3 Migrations as code, composed per module
Each module exports a `ModuleMigrations` value: a module name and a record of Kysely `Migration`s. The runner merges the records of all modules into one `MigrationProvider` and runs `Migrator.migrateToLatest()` over the shared `kysely_migration` table, so there is one global order. Migration names must match `^(\d{12})_([a-z][a-z0-9]*)_([a-z0-9_]+)$` (`<YYYYMMDDHHmm UTC>_<module>_<description>`); module names have no underscore, so the first two underscores split the name unambiguously; the runner rejects a name that does not match, whose module part differs from its set, or that appears in two sets, before running anything. Kysely sorts by name, so the timestamp is the global order. Kysely's default `allowUnorderedMigrations: false` is kept: a new migration sorting before an applied one fails loudly instead of running out of order. Alternatives rejected: per-module migrator tables (no global order, cross-module foreign keys unsafe); sequential numbers (collide across parallel branches); reading `.ts` files from a folder (absent in the compiled binary).

The outbox is the store's own module set (`store`), so tests and the app run it like any other.

### D-4 Composed `Database` type
Each module exports its table interfaces (`OutboxTables` here). The app composes `type Database = OutboxTables & ProjectTables & ...`. `transact` is generic over `DB extends OutboxTables` so units see the full database; outbox functions (`enqueueEffect`, the dispatcher) take the non-generic `OutboxTables` instance, because Kysely table references inside a generic `DB` stay deferred and do not type-check. Assignability of the intersection was verified, so a module's repository can take `Kysely<ItsTables>` while the app passes the full database.

### D-5 Unit of work with event collection
`transact(db, clock, work)` runs `work(uow)` inside one immediate transaction. `uow` exposes the `Transaction`, `recordEvent(event)` and `enqueueEffect(effect)`. On commit it returns `{ value, events, enqueuedEffects }`; on throw it rolls back and rethrows, and the events are discarded. Events are a type parameter (`E`), so `domain-contracts` events plug in later; publishing them is the caller's job after `transact` returns, matching the ddd-standards rule "emit after commit". `transact` takes `Kysely<DB>`, not a `Transaction`; nested use is a programming error that Kysely already rejects at runtime.

### D-6 Outbox storage and idempotency
Table `store_effects`: `id` integer primary key, `kind` text, `idempotency_key` text unique, `payload` JSON text, `state` text (`pending|running|done|failed`), `consecutive_failures` integer, `next_attempt_at` integer (ms since epoch), `last_error` text null, `created_at` and `updated_at` integer ms. Index on `(state, next_attempt_at)`. Enqueue inserts with `on conflict (idempotency_key) do nothing` inside the caller's transaction and reports whether a row was added; a duplicate key is a no-op, not an error (ddd-standards D6: the repeated intent succeeds). Times come from the clock passed to `transact`; the dispatcher must use the same clock so due times compare consistently.

### D-7 Dispatcher: at-least-once, backoff, failure after three
`createEffectDispatcher({ db, handlers, clock, onFailed, onError, backoff, scheduler })`; infrastructure errors in runs started by the loop go to `onError`, so `wake()` never rejects:
- `recover()` sets `running` effects back to `pending` (crash between claim and completion). Run once at startup.
- `runDue()` repeatedly claims the oldest due `pending` effect (`update … set state = 'running' where id = ? and state = 'pending'`), calls its handler outside any transaction, then marks it `done`, or records the failure. It returns the number processed. Effects run one at a time.
- A failure increments `consecutive_failures` and stores the error message. Below the limit (3) the effect goes back to `pending` with `next_attempt_at = now + delay(n)`; at the limit it becomes `failed`, and `onFailed` receives it. A missing handler counts as a failure, so a misconfigured kind is surfaced, not dropped.
- `delay(n) = min(baseMs * 2^(n-1), maxMs)`, defaults `baseMs = 1000`, `maxMs = 60000`, a pure function tested alone.
- `retryFailed(id)` resets a `failed` effect to `pending` with zero failures and returns `true`; for an unknown or non-failed id it changes nothing and returns `false` (used later by the UI).
- `start()` runs `recover()`, then `runDue()`, then schedules the next `runDue()` at the earliest `next_attempt_at` of a pending effect; `wake()` runs `runDue()` now (coalesced if a run is in progress) and is called by the caller after a `transact` whose result lists enqueued effects; `stop()` clears the timer and waits for an in-flight run. A scheduler seam (`schedule(callback, delayMs)` returning a cancel function, defaulting to `setTimeout`) lets tests drive the loop without real waits. `runDue` is also callable directly.
Delivery is at-least-once: a crash after the handler's external call and before `done` repeats the effect, so handlers receive the idempotency key and must pass it to the external system. Alternatives rejected: running effects inside the transaction (violates store first, act after); exactly-once (impossible with external systems).

### D-8 Injected time, not `domain-contracts`
The dispatcher and `enqueueEffect` take `clock: { now(): Date }`, structurally compatible with the planned `Clock` port, so no import from the unmerged package is needed. The timer goes through the scheduler seam of D-7, so scheduling is tested with fake time.

### D-9 pi-durable proof
`@earendil-works/pi-durable`, `@earendil-works/chord` and `@earendil-works/pi-ai` 1.8.0 are exact-pinned dev dependencies of `@livespec/store`, used only by one test: open and migrate the store, open pi-durable storage on the same path with prefix `pi_`, open the harness root, write through both, close and reopen both, and assert both sets of tables and data are present and no non-`pi_` table belongs to pi-durable. No runtime code imports pi-durable.

### D-10 Test helper
`createTestStore({ modules })` makes a fresh directory with `mkdtemp` under the OS temp directory, opens a file database there (not `:memory:`, so WAL and the pi-durable proof behave as in production), runs the migrations and returns the store plus `dispose()` (also `Symbol.asyncDispose`), which closes it and removes the directory.

## Risks / Trade-offs

- [Two writers on one file: Kysely (bun:sqlite) and pi-durable (node:sqlite)] → WAL, `busy_timeout`, immediate transactions; the proof test writes through both; short transactions are a convention for callers.
- [At-least-once can repeat an external effect after a crash] → mandatory idempotency key passed to handlers; documented on the handler type.
- [Strict migration order fails when a branch merges a migration older than one already applied on a dev database] → loud error naming the migration; fix by renaming to a newer timestamp before merge. Production has no data before the first release.
- [Sequential dispatch can delay effects behind a slow handler] → acceptable for one local user; parallelism is a later change if needed.
- [JSON payload is untyped at rest] → handlers receive the payload as `unknown` and validate it, because a row may outlive the code version that wrote it; a typed kind→payload map is left to the modules that define effect kinds.
- [Done effects accumulate, since keys stay reserved while their row exists] → negligible for one local user; pruning with a retention rule is left to a later change.
- [Unknown handler kind] → counted as failure and surfaced after three, not silently skipped.

## Migration Plan

New package only; no existing data. Rollback is removing the package and its dependencies.

## Open Questions

None.
