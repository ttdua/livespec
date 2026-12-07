# sqlite-store Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/sqlite-store/spec.md` and `design.md`.

**Goal:** Ship `@livespec/store`: Kysely on `bun:sqlite`, composed module migrations, a transaction helper with event collection, and a crash-safe effects outbox with its dispatcher.

**Architecture:** One workspace package split by responsibility: connection, migrations, transaction, outbox (schema, enqueue, pure backoff, row-level queue operations, dispatcher, scheduling loop) and a test helper. Domain events are a type parameter and time is injected, so nothing depends on the unmerged `domain-contracts`.

**Tech Stack:** Bun 1.4.5, TypeScript 6 strict, `bun:test`, `kysely@0.29.9` (`Migrator` from `kysely/migration`), `kysely-bun-sqlite-dialect@1.0.0`; dev only: `@earendil-works/pi-durable@1.8.0`, `@earendil-works/chord@1.8.0`, `@earendil-works/pi-ai@1.8.0`.

## Global Constraints

- Bun only; add dependencies with `bun add -E` inside `packages/store`; exact versions; `bun.lock` is the only lockfile.
- `"license": "SEE LICENSE IN LICENSE.md"` in `packages/store/package.json`; `private: true`; `type: module`.
- Code, comments, docs and commits in English; conventional commits scoped `store` (e.g. `feat(store): ...`).
- TDD: every step pair writes the failing test first. Tests live next to the code as `*.test.ts` (root `tsconfig.json` includes `packages/*/src`, so tests are type-checked).
- `bun run check` (typecheck, `oxlint --deny-warnings`, `oxfmt --check`, `bun test`, build) passes at the end of every task.
- No `any` in public signatures. Where Kysely requires `Kysely<any>` (the `Migrator`), confine it to one line with a comment.
- Pragmas: `journal_mode = WAL`, `foreign_keys = ON`, `busy_timeout = 5000`; `transactionBehavior: "immediate"`.
- Migration name regex: `^(\d{12})_([a-z][a-z0-9]*)_([a-z0-9_]+)$`.
- Backoff defaults `baseMs = 1000`, `maxMs = 60000`; `MAX_CONSECUTIVE_FAILURES = 3`.

## Review Focus

1. A handler that throws a non-`Error` value (string, `undefined`) must still be recorded as a failure with a readable message → test in Task 5 (`records a thrown non-Error value as a failure message`).
2. `wake()` called while a run is in progress must not run the same effect twice or run two handlers concurrently → test in Task 5 (`wake during a run does not overlap handlers`).
3. A unit of work that enqueues the same idempotency key twice in one transaction must store one effect and list it once → test in Task 3 (`same key twice in one unit lists one effect`).
4. A payload that is not JSON-serialisable (e.g. contains a `bigint`) must make `enqueueEffect` reject inside the unit, so the transaction rolls back → test in Task 3 (`rejects a payload that cannot be serialised`).
5. `stop()` while a handler is running must wait for it and leave the effect `done` (or recorded as failed), never `running` → test in Task 5 (`stop waits for the in-flight effect`).

---

## Contracts

All exported from `@livespec/store` unless marked `@livespec/store/testing`.

| Name | new / modified | Shape | public |
|---|---|---|---|
| `openStore` | new | `openStore<DB>(path: string): Kysely<DB>` — creates the file, applies the pragmas, `BunSqliteDialect` with `transactionBehavior: "immediate"`; the store's `close()` (tasks 1.2, design D-2) is Kysely's own `db.destroy()`, which closes the handle, so no wrapper type is added | yes |
| `ModuleMigrations` | new | `interface ModuleMigrations { readonly module: string; readonly migrations: Readonly<Record<string, Migration>> }` (`Migration` from `kysely/migration`) | yes |
| `MigrationNameError` | new | `class MigrationNameError extends Error { readonly migrationName: string; readonly reason: "malformed" \| "module-mismatch" \| "duplicate" }` | yes |
| `validateMigrationNames` | new | `validateMigrationNames(modules: readonly ModuleMigrations[]): void` — throws `MigrationNameError` | yes |
| `migrateToLatest` | new | `migrateToLatest<DB>(db: Kysely<DB>, modules: readonly ModuleMigrations[]): Promise<readonly string[]>` — validates names first, returns names applied in this run, rethrows the migrator's error | yes |
| `storeMigrations` | new | `ModuleMigrations` with `module: "store"` and migration `202612070000_store_create_effects` | yes |
| `OutboxTables` | new | `interface OutboxTables { store_effects: StoreEffectsTable }`; `StoreEffectsTable { id: Generated<number>; kind: string; idempotency_key: string; payload: string; state: EffectState; consecutive_failures: Generated<number>; next_attempt_at: number; last_error: Generated<string \| null>; created_at: number; updated_at: number }` | yes |
| `store_effects` table | new | columns as `StoreEffectsTable`; `id integer primary key autoincrement`; `idempotency_key text not null unique`; `state text not null check (state in ('pending','running','done','failed'))`; `consecutive_failures integer not null default 0`; times are integer ms since epoch; index `store_effects_due_idx (state, next_attempt_at)` | yes (file format) |
| `EffectState` | new | `"pending" \| "running" \| "done" \| "failed"` | yes |
| `Clock` | new | `interface Clock { now(): Date }` (structurally compatible with the planned `domain-contracts` port) | yes |
| `NewEffect` | new | `interface NewEffect { readonly kind: string; readonly idempotencyKey: string; readonly payload: unknown }` — payload must be JSON-serialisable | yes |
| `EnqueuedEffect` | new | `interface EnqueuedEffect { readonly id: number; readonly kind: string; readonly idempotencyKey: string }` | yes |
| `EnqueueResult` | new | `{ readonly added: true; readonly effect: EnqueuedEffect } \| { readonly added: false }` | yes |
| `enqueueEffect` | new | `enqueueEffect(trx: Transaction<OutboxTables>, clock: Clock, effect: NewEffect): Promise<EnqueueResult>` — non-generic: inside a generic `DB`, Kysely table references stay deferred and do not type-check; callers pass any `Transaction<DB>` with `DB extends OutboxTables`, which is assignable | yes |
| `UnitOfWork` | new | `interface UnitOfWork<DB, E> { readonly trx: Transaction<DB>; recordEvent(event: E): void; enqueueEffect(effect: NewEffect): Promise<EnqueueResult> }` — doc comment: use only `trx` inside the unit; the store has one connection, so querying through the outer `db` inside a unit waits on the open transaction and deadlocks | yes |
| `TransactResult` | new | `interface TransactResult<T, E> { readonly value: T; readonly events: readonly E[]; readonly enqueuedEffects: readonly EnqueuedEffect[] }` | yes |
| `transact` | new | `transact<DB extends OutboxTables, E, T>(db: Kysely<DB>, clock: Clock, work: (uow: UnitOfWork<DB, E>) => Promise<T>): Promise<TransactResult<T, E>>` — callers annotate the unit parameter (`uow: UnitOfWork<Database, DomainEvent>`) or pass `E` explicitly; otherwise `E` infers as `unknown` | yes |
| `EffectToRun` | new | `interface EffectToRun { readonly id: number; readonly kind: string; readonly idempotencyKey: string; readonly payload: unknown }` | yes |
| `EffectHandler` | new | `type EffectHandler = (effect: EffectToRun) => Promise<void>` — doc comment: at-least-once; pass `idempotencyKey` to the external system; validate `payload` | yes |
| `FailedEffect` | new | `interface FailedEffect { readonly id: number; readonly kind: string; readonly idempotencyKey: string; readonly lastError: string }` | yes |
| `BackoffPolicy` | new | `interface BackoffPolicy { readonly baseMs: number; readonly maxMs: number }`; `DEFAULT_BACKOFF: BackoffPolicy = { baseMs: 1000, maxMs: 60000 }` | yes |
| `backoffDelayMs` | new | `backoffDelayMs(consecutiveFailures: number, policy: BackoffPolicy): number` = `min(baseMs * 2 ** (consecutiveFailures - 1), maxMs)` | yes |
| `MAX_CONSECUTIVE_FAILURES` | new | `3` | yes |
| `Scheduler` | new | `interface Scheduler { schedule(callback: () => void, delayMs: number): () => void }` (returns a cancel function); default wraps `setTimeout`/`clearTimeout` and is intentionally not `unref`'d (the daemon keeps running; `stop()` clears it) | yes |
| `EffectDispatcherOptions` | new | `interface EffectDispatcherOptions { db: Kysely<OutboxTables>; handlers: Readonly<Record<string, EffectHandler>>; clock: Clock; onFailed: (effect: FailedEffect) => void; onError: (error: unknown) => void; backoff?: BackoffPolicy; scheduler?: Scheduler }` — `onError` receives infrastructure errors (database failures) from runs started by `start`, `wake` or the timer, after `start`'s recovery; handler failures never reach it; a failing recovery makes `start()` reject instead | yes |
| `EffectDispatcher` | new | `interface EffectDispatcher { recover(): Promise<number>; runDue(): Promise<number>; retryFailed(id: number): Promise<boolean>; start(): Promise<void>; wake(): Promise<void>; stop(): Promise<void> }` — `runDue` returns the number of attempts made (successful or failed); `wake()` resolves when the run it triggered (or the run it was coalesced into, including the rerun) has finished, never rejects (errors go to `onError`), and resolves immediately when stopped, so callers may ignore it; `recover`, `runDue` and `retryFailed` called directly reject on database errors | yes |
| `createEffectDispatcher` | new | `createEffectDispatcher(options: EffectDispatcherOptions): EffectDispatcher` | yes |
| `TestStore` | new | `@livespec/store/testing`: `interface TestStore<DB> extends AsyncDisposable { readonly db: Kysely<DB>; readonly path: string; dispose(): Promise<void> }` | yes |
| `createTestStore` | new | `@livespec/store/testing`: `createTestStore<DB extends OutboxTables>(options?: { modules?: readonly ModuleMigrations[] }): Promise<TestStore<DB>>` — always runs `storeMigrations` first | yes |

---

## Task 1: Package and connection — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Create: `packages/store/package.json`, `packages/store/src/connection.ts`, `packages/store/src/connection.test.ts`, `packages/store/src/index.ts`, `packages/store/src/testing.ts` (placeholder export so the `./testing` entry resolves; filled in Task 4)
- Modify: `bun.lock`
- Remove: nothing (`packages/sample` stays)

**Interfaces:**
- Produces: `openStore` (Contracts).

- [ ] **Step 1:** Create `packages/store/package.json` (`name: "@livespec/store"`, `private`, `license`, `type: module`, `exports: { ".": "./src/index.ts", "./testing": "./src/testing.ts" }`), then in `packages/store` run `bun add -E kysely@0.29.9 kysely-bun-sqlite-dialect@1.0.0`. Expected: `bun install --frozen-lockfile` at the root succeeds; `bun test tests/repo` passes (exact pins, license).
- [ ] **Step 2:** Write failing tests in `connection.test.ts` (each uses its own `mkdtemp` directory, removed in `afterEach`):
  - `creates the file with WAL, foreign keys and busy timeout`: path does not exist → after `openStore` and one query, file exists; `pragma journal_mode` = `"wal"`, `pragma foreign_keys` = `1`, `pragma busy_timeout` ≥ `5000`.
  - `enforces foreign keys`: create `parent(id integer primary key)` and `child(parent_id integer references parent(id))`; insert `child(parent_id = 1)` rejects with a message containing `FOREIGN KEY`.
  - `transaction holds the write lock from its start`: first create `t(id integer primary key)` through the store; then inside `db.transaction().execute(async () => { ... })`, before any statement, a second `new Database(path)` with `busy_timeout = 0` running `insert` throws an error whose message contains `locked` or `busy`; after the transaction ends the same insert succeeds.
  - `closed store fails queries and releases the file`: after `await db.destroy()`, a `selectFrom` rejects; `rm(dir, { recursive: true })` succeeds and the directory (including `-wal`/`-shm` files) no longer exists.
- [ ] **Step 3:** Run `bun test packages/store/src/connection.test.ts`. Expected: FAIL (`openStore` not found).
- [ ] **Step 4:** Implement `openStore<DB>(path: string): Kysely<DB>` in `src/connection.ts`: `new Database(path, { create: true })`, run the three pragmas on the raw handle, return `new Kysely<DB>({ dialect: new BunSqliteDialect({ database, transactionBehavior: "immediate" }) })`. Re-export from `src/index.ts`.
- [ ] **Step 5:** Run `bun test packages/store` then `bun run check`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(store): open SQLite through Kysely with WAL, foreign keys and immediate transactions`.

---

## Task 2: Migrations and composed database type — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `packages/store/src/migrations.ts`, `packages/store/src/migrations.test.ts`, `packages/store/src/composed-database.test.ts`
- Modify: `packages/store/src/index.ts`

**Interfaces:**
- Consumes: `openStore`.
- Produces: `ModuleMigrations`, `MigrationNameError`, `validateMigrationNames`, `migrateToLatest` (Contracts).

- [ ] **Step 1:** Write failing tests for `validateMigrationNames` (pure, no database):
  - `accepts well-formed names across modules`: modules `alpha` with `202601010000_alpha_create_items` and `beta` with `202601010100_beta_create_tags` → no throw.
  - `rejects a malformed name`: `alpha` with `2026_alpha_x` → throws `MigrationNameError` with `migrationName: "2026_alpha_x"`, `reason: "malformed"`, and the message contains the name. Also `202601010000_Alpha_x` (uppercase module) → `malformed`.
  - `rejects a module mismatch`: set `alpha` containing `202601010000_beta_x` → `reason: "module-mismatch"`.
  - `rejects a duplicate name across sets`: two sets named `alpha` both with `202601010000_alpha_x` → `reason: "duplicate"`.
- [ ] **Step 2:** Run `bun test packages/store/src/migrations.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `ModuleMigrations`, `MigrationNameError` and `validateMigrationNames` in `src/migrations.ts` with the Global Constraints regex.
- [ ] **Step 4:** Write failing tests for `migrateToLatest` on a temporary file database (helper local to the test file; `createTestStore` arrives in Task 4):
  - `applies every migration of two modules in name order on a fresh database`: `beta` migration named earlier than `alpha`'s; each migration appends its name to a shared array → array and return value equal both names in ascending order; both tables exist.
  - `applies only the new migration on an existing database`: run with `alpha` v1, insert a row, run again with `alpha` v1 plus `202601010200_alpha_add_column` → returns only the new name; the row still exists; the first migration's `up` ran once.
  - `applies nothing when up to date`: second identical run returns `[]`.
  - `rejects bad names before running anything`: a set with one valid and one malformed name → rejects with `MigrationNameError`; `kysely_migration` holds no rows (or does not exist) and the valid migration's table does not exist.
  - `stops on a failing migration and does not record it`: second migration throws `new Error("boom")` → rejects with that error; `kysely_migration` does not list the failing name.
- [ ] **Step 5:** Run the tests. Expected: FAIL.
- [ ] **Step 6:** Implement `migrateToLatest<DB>(db, modules)`: call `validateMigrationNames`, merge all records into one `MigrationProvider`, `new Migrator({ db, provider })` (the one `Kysely<any>` cast, commented), `migrateToLatest()`, throw `error` when set, return names with status `Success`. Re-export from `index.ts`.
- [ ] **Step 7:** Write `composed-database.test.ts`: declare `interface ItemTables { items: { id: Generated<number>; name: string } }`, `type Database = OutboxTables & ItemTables` (use a local stand-in `interface StoreTables { store_effects: { id: Generated<number> } }` until Task 3 exports `OutboxTables`, then switch to `OutboxTables` in Task 3 Step 1), a function `countItems(db: Kysely<ItemTables>): Promise<number>`, and a test `composed database is accepted by module-typed functions` that opens a `Kysely<Database>`, migrates an `items` table and passes the instance to `countItems` → returns `0`. Type checking is the assertion; `bun run typecheck` must pass.
- [ ] **Step 8:** Run `bun test packages/store` and `bun run check`. Expected: PASS.
- [ ] **Step 9:** Commit `feat(store): compose module migrations with one global order`.

---

## Task 3: Outbox schema, transaction helper and enqueue — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:**
- Create: `packages/store/src/outbox/schema.ts`, `packages/store/src/outbox/enqueue.ts`, `packages/store/src/outbox/enqueue.test.ts`, `packages/store/src/transaction.ts`, `packages/store/src/transaction.test.ts`, `packages/store/src/clock.ts` (the `Clock` interface only)
- Modify: `packages/store/src/index.ts`, `packages/store/src/composed-database.test.ts`

**Interfaces:**
- Consumes: `openStore`, `migrateToLatest`, `ModuleMigrations`.
- Produces (`enqueueEffect` is non-generic over `Transaction<OutboxTables>`, see Contracts): `Clock`, `OutboxTables`, `EffectState`, `storeMigrations`, `NewEffect`, `EnqueuedEffect`, `EnqueueResult`, `enqueueEffect`, `UnitOfWork`, `TransactResult`, `transact` (Contracts).

- [ ] **Step 1:** In `outbox/schema.ts` define `EffectState`, `StoreEffectsTable`, `OutboxTables` and `storeMigrations` (migration `202612070000_store_create_effects` creating `store_effects` and `store_effects_due_idx` exactly as in Contracts). Switch `composed-database.test.ts` to `OutboxTables`. Run `bun run typecheck`. Expected: PASS (covers only the swap; the `transact` part is added in Step 7).
- [ ] **Step 2:** Write failing tests in `transaction.test.ts` (temporary database migrated with `storeMigrations` and an `items` module; fixed clock `{ now: () => new Date(1_000_000) }`):
  - `commits and returns value and events in order`: unit inserts an item, records `{ type: "a" }` then `{ type: "b" }`, returns `42` → result `value: 42`, `events` equal `[{ type: "a" }, { type: "b" }]`; item row exists.
  - `lists only newly added effects`: pre-commit an effect with key `k1`; unit enqueues `k2` and `k1` → `enqueuedEffects` has one entry with `idempotencyKey: "k2"`.
  - `same key twice in one unit lists one effect`: unit enqueues `k3` twice → one row with `k3`, `enqueuedEffects.length === 1`, second call returns `{ added: false }`.
  - `rolls back writes, events and effects when the unit throws`: unit inserts an item, records an event, enqueues `k4`, throws `const boom = new Error("boom")` → `transact` rejects with `boom` (same instance); no item row; no `store_effects` row with `k4`.
- [ ] **Step 3:** Write failing tests in `outbox/enqueue.test.ts`:
  - `stores a pending effect due now`: `enqueueEffect(trx, clock, { kind: "notify", idempotencyKey: "k", payload: { to: "u" } })` inside a committed transaction → row with `state: "pending"`, `consecutive_failures: 0`, `next_attempt_at: 1_000_000`, `JSON.parse(payload)` equals `{ to: "u" }`, `last_error: null`; result `{ added: true, effect: { id, kind: "notify", idempotencyKey: "k" } }`.
  - `ignores a reserved key in any state`: for each state `done` and `failed` (set directly by SQL), enqueueing the same key returns `{ added: false }` and the row count for that key stays `1`.
  - `rejects a payload that cannot be serialised`: payload `{ n: 1n }` → rejects; used inside `transact`, the transaction rolls back.
- [ ] **Step 4:** Run `bun test packages/store`. Expected: FAIL.
- [ ] **Step 5:** Implement `enqueueEffect` in `outbox/enqueue.ts` over `Transaction<OutboxTables>`: `JSON.stringify` the payload (reject `undefined` result too); set every non-generated column explicitly; `insertInto("store_effects")…onConflict((oc) => oc.column("idempotency_key").doNothing()).returning(["id", "kind", "idempotency_key"])`; no row → `{ added: false }`. Times from `clock.now().getTime()`.
- [ ] **Step 6:** Implement `transact` in `src/transaction.ts`: `db.transaction().execute(async (trx) => …)` with a per-call events array and enqueued array; `uow.enqueueEffect` delegates to `enqueueEffect` and appends added effects; return the result after `execute` resolves; let errors propagate. Pass `trx` to `enqueueEffect` as `Transaction<OutboxTables>`; if TypeScript cannot relate the generic `Transaction<DB>`, use one commented cast at that call only. Re-export everything from `index.ts`.
- [ ] **Step 7:** Extend `composed-database.test.ts`: the same `Kysely<Database>` is passed to `transact` (unit typed `UnitOfWork<Database, never>`), which inserts an item through `uow.trx`. Run `bun test packages/store` and `bun run check`. Expected: PASS.
- [ ] **Step 8:** Commit `feat(store): transaction helper with event collection and effects outbox enqueue`.

---

## Task 4: Test helper — implements 4

**Covers:** 4.1
**Difficulty:** Easy
**Blocked by:** Task 3

**Files:**
- Modify: `packages/store/src/testing.ts`
- Create: `packages/store/src/testing.test.ts`

**Interfaces:**
- Consumes: `openStore`, `migrateToLatest`, `storeMigrations`, `OutboxTables`.
- Produces: `TestStore`, `createTestStore` (Contracts). Later tasks use it instead of their local helpers.

- [ ] **Step 1:** Write failing tests:
  - `creates isolated migrated databases`: two stores with an `items` module; insert into the first → the second has `0` items; both have `store_effects`; paths differ.
  - `dispose removes the temporary directory`: `await store.dispose()` → `existsSync(dirname(store.path))` is `false`; a query on `store.db` rejects.
  - `await using disposes the store`: inside a block with `await using store = await createTestStore()`, capture the path; after the block the directory is gone.
- [ ] **Step 2:** Run `bun test packages/store/src/testing.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `createTestStore` in `src/testing.ts`: `mkdtemp(join(tmpdir(), "livespec-store-"))`, `openStore(join(dir, "store.sqlite"))`, `migrateToLatest(db, [storeMigrations, ...modules])`; `dispose` destroys the db then `rm(dir, { recursive: true, force: true })`, idempotent; `[Symbol.asyncDispose]` calls `dispose`. If migration fails, dispose before rethrowing.
- [ ] **Step 4:** Replace the local temporary-database helpers in `transaction.test.ts` and `outbox/enqueue.test.ts` with `createTestStore`. Run `bun test packages/store` and `bun run check`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(store): temporary database per test`.

---

## Task 5: Effect dispatcher — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5
**Difficulty:** Hard
**Blocked by:** Task 4

**Files:**
- Create:
  - `packages/store/src/outbox/backoff.ts` + `backoff.test.ts`
  - `packages/store/src/outbox/effect-queue.ts`: row reads and state transitions only
  - `packages/store/src/outbox/effect-runner.ts`: `createEffectRunner(options)` returning `{ recover, runDue, retryFailed }` (handler lookup and invocation, failure recording); tests in `effect-runner.test.ts`
  - `packages/store/src/outbox/dispatch-loop.ts`: `class DispatchLoop` holding `started`, the in-flight run, the `rerun` flag and the timer cancel function as private fields, with `start()`, `wake()`, `stop()`; constructed with `{ runDue, recover, nextDueAt, clock, scheduler, onError }`; tests in `dispatch-loop.test.ts`
  - `packages/store/src/outbox/effect-dispatcher.ts`: `createEffectDispatcher` composing the runner and the loop (no logic of its own); it is the only file importing both
  - `packages/store/src/outbox/test-support.ts`: mutable fake clock, manual scheduler (`fire()` runs and clears due callbacks) and a deferred helper; not exported from the package
- Modify: `packages/store/src/index.ts`

**Interfaces:**
- Consumes: `transact`, `enqueueEffect`, `OutboxTables`, `Clock`, `createTestStore`.
- Produces: `BackoffPolicy`, `DEFAULT_BACKOFF`, `backoffDelayMs`, `MAX_CONSECUTIVE_FAILURES`, `EffectToRun`, `EffectHandler`, `FailedEffect`, `Scheduler`, `EffectDispatcherOptions`, `EffectDispatcher`, `createEffectDispatcher` (Contracts).
- `effect-queue.ts` (internal; every function takes `db: Kysely<OutboxTables>`): `claimNextDue(db, nowMs): Promise<ClaimedEffect | undefined>` (oldest by `next_attempt_at, id` among `pending` with `next_attempt_at <= nowMs`; the `update … where id = ? and state = 'pending'` guards the claim), `markDone(db, id, nowMs)`, `recordFailure(db, id, message, nowMs, policy): Promise<{ failed: boolean; consecutiveFailures: number }>`, `resetRunning(db, nowMs): Promise<number>`, `resetFailed(db, id, nowMs): Promise<boolean>`, `earliestPendingDueAt(db): Promise<number | undefined>`.

- [ ] **Step 1:** Write failing `backoff.test.ts`: `backoffDelayMs(1, { baseMs: 1000, maxMs: 60000 })` = `1000`, `(2, …)` = `2000`, `(3, …)` = `4000`; `backoff delay is capped`: `(8, { baseMs: 1000, maxMs: 60000 })` = `60000` and `(3, { baseMs: 100, maxMs: 250 })` = `250`. Run; FAIL. Implement `backoff.ts`; run; PASS.
- [ ] **Step 2:** Write failing `effect-runner.test.ts` (fake clock starting at `1_000_000`; backoff `{ baseMs: 1000, maxMs: 60000 }`; effects committed with `transact`; `onFailed` collects into an array):
  - `performs a committed effect once`: `runDue()` twice → handler called once with `{ id, kind, idempotencyKey, payload }` (payload parsed), state `done`; first `runDue` returns `1`, second `0`.
  - `runs due effects one at a time in order`: two effects; handlers push `start:<key>`/`end:<key>` around an `await Promise.resolve()` → log is `start:k1, end:k1, start:k2, end:k2`.
  - `leaves an effect that is not yet due`: set `next_attempt_at` to `now + 5000` → `runDue()` returns `0`, handler not called.
  - `recovers an interrupted effect`: set a row to `running` → `recover()` returns `1`, state `pending`; next `runDue()` calls the handler.
  - `effect from a rolled-back transaction never runs`: `transact` enqueues key `kr` then throws → no `store_effects` row with `kr`; `runDue()` returns `0`; handler never called.
  - `retries a failing effect with backoff`: handler throws twice then resolves. After failure 1: state `pending`, `consecutive_failures: 1`, `next_attempt_at = now + 1000`; `runDue()` at `now + 999` does not call it; at `+1000` it runs and fails; `next_attempt_at = that now + 2000`; advancing `1999` does not run it, `+2000` runs it → `done`.
  - `reports after three failures in a row`: handler always throws `new Error("down")`; advance past each due time; after the third run state `failed`, `last_error: "down"`, `onFailed` called once with `{ id, kind, idempotencyKey, lastError: "down" }`; advancing 1 hour and `runDue()` does not call the handler.
  - `surfaces an effect without a handler`: kind `unknown.kind`, no handler → after three runs `failed`, `last_error` contains `unknown.kind`, `onFailed` called.
  - `records a thrown non-Error value as a failure message`: handler throws `"nope"` → `last_error: "nope"`; handler throws `undefined` → `last_error` is a non-empty string.
  - `retries a failed effect on request`: failed effect; `retryFailed(id)` returns `true`, state `pending`, `consecutive_failures: 0`, due now; a succeeding handler then makes it `done`.
  - `retry of an effect that is not failed changes nothing`: `retryFailed` on a pending effect id and on `999999` returns `false`; the pending row is unchanged.
  - `a success resets the failure count`: fail once, succeed → `consecutive_failures` is `0` on the `done` row.
- [ ] **Step 3:** Run `bun test packages/store/src/outbox/effect-runner.test.ts`. Expected: FAIL.
- [ ] **Step 4:** Implement `effect-queue.ts` with the internal signatures above; `recordFailure` increments the count, sets `last_error`, and sets `failed` when the count reaches `MAX_CONSECUTIVE_FAILURES`, else `pending` with `next_attempt_at = nowMs + backoffDelayMs(count, policy)`; `markDone` sets `consecutive_failures = 0`.
- [ ] **Step 5:** Implement `effect-runner.ts`: `runDue` counts attempts and loops `claimNextDue` → handler lookup (missing → failure message `No effect handler registered for kind "<kind>"`) → `await handler(effect)` outside any transaction → `markDone` or `recordFailure`; on `failed`, call `onFailed`. Error messages: `error instanceof Error ? error.message : String(error)`, falling back to `"Effect handler failed without a message"` when empty. `recover` = `resetRunning`; `retryFailed` = `resetFailed`.
- [ ] **Step 6:** Run the runner tests. Expected: PASS.
- [ ] **Step 7:** Write failing `dispatch-loop.test.ts` against `createEffectDispatcher` (real runner on a test store) with the manual scheduler and fake clock. A timer-driven run is awaited by `scheduler.fire(); await dispatcher.wake()`, which coalesces into the run the timer started:
  - `started dispatcher performs effects after wake`: `await start()`, commit an effect, `await wake()` → handler called, state `done`; no direct `runDue` call in the test.
  - `start recovers and performs interrupted effects`: a `running` row before `start()` → after start resolves, handler called and state `done`.
  - `retry is performed when it becomes due`: handler fails once; after the failure the scheduler holds a timer with `delayMs = 1000`; advance clock `1000`, `fire()`, `await dispatcher.wake()` → handler called a second time, and the `onRun` hook shows the run containing the second attempt had trigger `"timer"`. This test builds `DispatchLoop` directly over a real runner (`createEffectRunner`) so it can pass `onRun`.
  - `stopped dispatcher performs nothing`: `await start()`, `await stop()`, commit, `await wake()`, `fire()` → handler not called; scheduler has no pending timer.
  - `wake during a run does not overlap handlers`: commit effect `k1` whose handler awaits a deferred; start `wake()` (promise A); while blocked, commit effect `k2` and call `wake()` twice (promises B, C); resolve the deferred; await A, B, C → both effects `done`, each handler called once, an `active` counter never exceeded `1` (the rerun picked up `k2`).
  - `reports infrastructure errors to onError`: a `runDue` stub (unit test of `DispatchLoop` directly) that rejects with `new Error("db down")` → `await wake()` resolves, `onError` received that error, and the loop still schedules the next run.
  - `stop waits for the in-flight effect`: handler awaiting a deferred; call `stop()`, resolve the deferred, await `stop()` → state `done`.
- [ ] **Step 8:** Run; FAIL. Implement `DispatchLoop` in `dispatch-loop.ts` and `createEffectDispatcher` in `effect-dispatcher.ts`: one in-flight run promise; every loop-started run catches errors into `onError`; `wake()` while running sets a `rerun` flag and returns a promise for the run including that rerun; after each run, cancel any timer and, if started, schedule the next run at `max(0, earliestPendingDueAt - now)`; `stop()` clears `started`, cancels the timer and awaits the in-flight run; `start()` awaits `recover()` (rejecting if `recover` fails, so startup failures are visible to the caller) then a run. Errors from runs and from `nextDueAt` in loop-started work go to `onError`, and the loop keeps scheduling. For the timer test, `DispatchLoop` tags each run with its trigger (`"start" | "wake" | "timer"`) when calling an optional `onRun` test hook in its constructor options (internal, not on `EffectDispatcherOptions`). Default scheduler wraps `setTimeout`/`clearTimeout`. Export the public names from `index.ts`.
- [ ] **Step 9:** Run `bun test packages/store` and `bun run check`. Expected: PASS.
- [ ] **Step 10:** Commit `feat(store): effect dispatcher with backoff, failure reporting and scheduling`.

---

## Task 6: pi-durable coexistence proof — implements 6

**Covers:** 6.1, 6.2
**Difficulty:** Normal
**Blocked by:** Task 4

**Files:**
- Modify: `packages/store/package.json`, `bun.lock`
- Create: `packages/store/src/pi-durable-coexistence.test.ts`

**Interfaces:**
- Consumes: `createTestStore`, `transact`, `storeMigrations`.

- [ ] **Step 1:** In `packages/store` run `bun add -d -E @earendil-works/pi-durable@1.8.0 @earendil-works/chord@1.8.0 @earendil-works/pi-ai@1.8.0`. Expected: `bun install --frozen-lockfile` and `bun test tests/repo` pass.
- [ ] **Step 2:** Write the test `application and pi-durable tables coexist and persist`. Imports (as proven on `spike/bun-binary`, `app/src/lib/server/durable.ts`): `openNodeSqliteStorage` from `@earendil-works/pi-durable/storage/sqlite/node`; `Harness`, `createRegistry`, `defineEntry` from `@earendil-works/pi-durable`; `createModels` from `@earendil-works/pi-ai/models`; `BACKGROUND_CONTEXT` from `@earendil-works/chord/context` (used as `ctx`). Steps: `createTestStore` with an `items` module; insert an item and enqueue an effect via `transact`; `const storage = await openNodeSqliteStorage(store.path, { prefix: "pi_" })` → `const harness = await Harness.open(storage, { models: createModels(), registry: createRegistry() }, ctx)` → `const root = await harness.root(ctx)` → `await root.commit((tx) => tx.appendEntry(NoteEntry, root.id, { data: { text: "hello" } }), ctx)` with `NoteEntry = defineEntry<{ text: string }>("livespec.test-note")`; read back with `(await root.entries({ order: "ascending" }, 100, undefined, ctx)).items.filter((e) => NoteEntry.is(e))`; insert a second item through the store while pi-durable is open; `await harness.close(ctx)` and `await storage.close(ctx)`, `await store.db.destroy()`; reopen both (`openStore(store.path)` and pi-durable on the same path) → items `2`, the effect row exists, pi-durable root entries include the note with text `"hello"`; `sqlite_master` tables include `items`, `store_effects`, `kysely_migration` and at least one `pi_` table, and every table not in the application set (`items`, `store_effects`, `kysely_migration`, `kysely_migration_lock`, `sqlite_sequence`) starts with `pi_`. Close everything before `dispose()`.
- [ ] **Step 3:** Run `bun test packages/store/src/pi-durable-coexistence.test.ts`. Expected: PASS. (A proof test passes on first run; its strength is the table-name assertion, which fails for any non-`pi_` table pi-durable creates.)
- [ ] **Step 4:** Run `bun run check`. Expected: PASS.
- [ ] **Step 5:** Commit `test(store): prove pi-durable shares the database file`.

---

## Task 7: Public API and gate — implements 7

**Covers:** 7.1, 7.2
**Difficulty:** Easy
**Blocked by:** Task 5, Task 6

**Files:**
- Modify: `packages/store/src/index.ts` and the doc comments of the exported declarations
- Create: `packages/store/README.md`, `packages/store/src/public-api.test.ts`

**Interfaces:**
- Consumes: every Contracts name.

- [ ] **Step 1:** Write `public-api.test.ts`: `Object.keys(await import("./index")).sort()` equals the sorted runtime names of `@livespec/store` in Contracts (`DEFAULT_BACKOFF`, `MAX_CONSECUTIVE_FAILURES`, `MigrationNameError`, `backoffDelayMs`, `createEffectDispatcher`, `enqueueEffect`, `migrateToLatest`, `openStore`, `storeMigrations`, `transact`, `validateMigrationNames`), and `Object.keys(await import("./testing"))` equals `["createTestStore"]`. Run; fix exports until it passes. Then add doc comments to each exported declaration (`EffectHandler` states at-least-once delivery, idempotency key forwarding and payload validation).
- [ ] **Step 2:** Write `packages/store/README.md`: how a module declares `ModuleMigrations` and its table interface, composes `Database`, writes with `transact`, enqueues effects, registers handlers and calls `wake()` after a commit with `enqueuedEffects`, and uses `createTestStore`; the migration naming rule; the at-least-once rule; the one-connection rule (inside a unit use only `uow.trx`; never call `transact` or the outer `db` from inside a unit).
- [ ] **Step 3:** Run `bun run check`. Expected: PASS with no warnings.
- [ ] **Step 4:** Commit `docs(store): document the store API for module authors`.

---

## Scenario → test

- New file is created with the required settings → `connection.test.ts` › creates the file with WAL, foreign keys and busy timeout
- Foreign keys are enforced → `connection.test.ts` › enforces foreign keys
- Transaction holds the write lock from its start → `connection.test.ts` › transaction holds the write lock from its start
- Closed store releases the file → `connection.test.ts` › closed store fails queries and releases the file
- Fresh database is migrated → `migrations.test.ts` › applies every migration of two modules in name order on a fresh database
- Existing database gets only new migrations → `migrations.test.ts` › applies only the new migration on an existing database
- Re-running on an up-to-date database changes nothing → `migrations.test.ts` › applies nothing when up to date
- Failing migration stops the run → `migrations.test.ts` › stops on a failing migration and does not record it
- Malformed migration name is rejected → `migrations.test.ts` › rejects a malformed name, rejects a module mismatch, rejects bad names before running anything
- Duplicate migration name is rejected → `migrations.test.ts` › rejects a duplicate name across sets
- Composed database type is accepted → `composed-database.test.ts` › composed database is accepted by module-typed functions (plus `bun run typecheck`)
- Committed work returns events → `transaction.test.ts` › commits and returns value and events in order
- Committed work lists its new effects → `transaction.test.ts` › lists only newly added effects
- Rolled-back work discards writes and events → `transaction.test.ts` › rolls back writes, events and effects when the unit throws
- Effect is stored with the transaction → `outbox/enqueue.test.ts` › stores a pending effect due now
- Effect in a rolled-back transaction never runs → `outbox/effect-runner.test.ts` › effect from a rolled-back transaction never runs
- Duplicate idempotency key is ignored → `outbox/enqueue.test.ts` › ignores a reserved key in any state
- Committed effect is performed once → `outbox/effect-runner.test.ts` › performs a committed effect once
- Due effects run one at a time in order → `outbox/effect-runner.test.ts` › runs due effects one at a time in order
- Interrupted effect is resumed → `outbox/effect-runner.test.ts` › recovers an interrupted effect
- Effect not yet due is left alone → `outbox/effect-runner.test.ts` › leaves an effect that is not yet due
- Started dispatcher performs effects without a manual call → `outbox/dispatch-loop.test.ts` › started dispatcher performs effects after wake
- Start recovers and performs interrupted effects → `outbox/dispatch-loop.test.ts` › start recovers and performs interrupted effects
- Retry is performed when it becomes due → `outbox/dispatch-loop.test.ts` › retry is performed when it becomes due
- Stopped dispatcher performs nothing → `outbox/dispatch-loop.test.ts` › stopped dispatcher performs nothing
- Failing effect is retried with backoff → `outbox/effect-runner.test.ts` › retries a failing effect with backoff
- Backoff delay is capped → `outbox/backoff.test.ts` › backoff delay is capped
- Effect is reported after three failures in a row → `outbox/effect-runner.test.ts` › reports after three failures in a row
- Effect without a handler is surfaced → `outbox/effect-runner.test.ts` › surfaces an effect without a handler
- Failed effect is retried on request → `outbox/effect-runner.test.ts` › retries a failed effect on request
- Retry of an effect that is not failed changes nothing → `outbox/effect-runner.test.ts` › retry of an effect that is not failed changes nothing
- Both table sets coexist and persist → `pi-durable-coexistence.test.ts` › application and pi-durable tables coexist and persist
- Each test gets an isolated database → `testing.test.ts` › creates isolated migrated databases
- Disposal removes the database → `testing.test.ts` › dispose removes the temporary directory
