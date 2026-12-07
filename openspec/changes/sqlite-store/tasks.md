## 1. Package and connection

Blocked by: none

- [x] 1.1 Create `packages/store` from `packages/sample` as `@livespec/store` (exports `.` and `./testing`), add exact-pinned `kysely@0.29.9` and `kysely-bun-sqlite-dialect@1.0.0` with `bun add -E`, run `bun install` (design D-1)
- [x] 1.2 Test then implement `openStore(path)` in `src/connection.ts`: file creation, WAL, `foreign_keys`, `busy_timeout >= 5000`, immediate transactions, closing through Kysely's `destroy()` (spec: Store connection; design D-2)

## 2. Migrations and composed database type

Blocked by: 1

- [x] 2.1 Test then implement migration name validation (form, module match, uniqueness across sets) as a pure function in `src/migrations.ts` (spec: Migration names; design D-3)
- [x] 2.2 Test then implement `migrateToLatest(db, modules)` over one composed `MigrationProvider`: fresh database, existing database with one new migration, re-run with no changes, failing migration (spec: Module migrations)
- [x] 2.3 Add a type-level test that composes the store's tables with another module's tables and passes the instance to a function typed with the other module's tables only (spec: Composed database type; design D-4)

## 3. Outbox schema, transaction helper and enqueue

Blocked by: 2

- [x] 3.1 Define `OutboxTables` and the `store` module migration creating `store_effects` with the unique idempotency key and the `(state, next_attempt_at)` index (design D-6)
- [x] 3.2 Test then implement `transact(db, clock, work)` with `recordEvent` and `enqueueEffect`: commit returns value, events and newly added effects; throw rolls back and rethrows (spec: Transaction helper with event collection; design D-5)
- [x] 3.3 Test then implement enqueue: stored with the transaction, absent after rollback, duplicate key ignored and reported as not added (spec: Effects outbox storage, Effect idempotency keys)

## 4. Test helper

Blocked by: 3

- [x] 4.1 Test then implement `createTestStore({ modules })` in `src/testing.ts`: temporary directory, migrated file database, isolation between two stores, `dispose()` and `Symbol.asyncDispose` removing the directory (spec: Temporary test database; design D-10)

## 5. Effect dispatcher

Blocked by: 4

- [x] 5.1 Test then implement the pure backoff function, including the cap (spec: Effect retries and failure reporting; design D-7)
- [x] 5.2 Test then implement `runDue` and `recover`: claim, run outside a transaction, mark done, one at a time in order, not-yet-due skipped, interrupted effect resumed (spec: Effect dispatch after commit)
- [x] 5.3 Test then implement failure handling: retry with backoff, failed after three consecutive failures with `onFailed`, missing handler counted as failure (spec: Effect retries and failure reporting)
- [x] 5.4 Test then implement `retryFailed(id)` returning whether an effect was retried (spec: Retry of failed effects)
- [x] 5.5 Test then implement `start`, `wake` and `stop` over the scheduler seam: started dispatcher runs effects after wake, start recovers, timer-driven retry, stopped dispatcher runs nothing (spec: Dispatcher scheduling)

## 6. pi-durable coexistence proof

Blocked by: 4

- [x] 6.1 Add exact-pinned dev dependencies `@earendil-works/pi-durable@1.8.0`, `@earendil-works/chord@1.8.0`, `@earendil-works/pi-ai@1.8.0` to `@livespec/store` (design D-9)
- [x] 6.2 Write the proof test: migrate the store, open pi-durable storage on the same file with prefix `pi_`, write through both, close and reopen both, assert tables, data and the `pi_` prefix (spec: Shared file with pi-durable)

## 7. Public API and gate

Blocked by: 5, 6

- [ ] 7.1 Export the public API from `src/index.ts` with doc comments (including the at-least-once note on the handler type) and document the package's usage for later modules in `packages/store/README.md`
- [ ] 7.2 Run `bun run check` and fix every failure
