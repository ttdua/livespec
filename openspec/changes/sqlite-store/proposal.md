## Why

All workbench state lives in one SQLite file (D2), and the workflow must follow "store first, act after": a restart loses and duplicates nothing. No package provides a database connection, migrations, transactions or a crash-safe way to run side effects yet, and eight wave-2 changes are blocked on it. This change provides that foundation once, so each later module only adds its own tables and writes.

## What Changes

- New workspace package `@livespec/store` (`packages/store`).
- Open one SQLite file through `bun:sqlite` with WAL, foreign keys and a busy timeout, wrapped in Kysely with `kysely-bun-sqlite-dialect`.
- Migration runner on `kysely/migration` over migration sets that modules contribute as code; one global order; a typed `Database` interface composed from per-module table types. Works on a fresh and on an existing database.
- Transaction helper: a unit of work commits or rolls back as a whole; domain events recorded inside it are returned only after commit.
- Effects outbox: effects enqueued inside a transaction are stored with it and performed by a dispatcher only after commit; idempotency keys deduplicate them; failures are retried with backoff; an effect is marked failed and reported after three consecutive failures; effects interrupted by a crash are resumed at startup.
- Proof test that pi-durable opens the same file through `node:sqlite` with table prefix `pi_` and its tables coexist with application tables.
- Test helper that creates a temporary, migrated database per test and removes it afterwards.
- New exact-pinned dependencies: `kysely`, `kysely-bun-sqlite-dialect`; dev-only for the proof test: `@earendil-works/pi-durable`, `@earendil-works/chord`, `@earendil-works/pi-ai`.

## Capabilities

### New Capabilities
- `sqlite-store`: the SQLite connection and its settings, composed migrations, the transaction helper with domain event collection, the effects outbox and its dispatcher, coexistence with pi-durable in one file, and per-test temporary databases.

### Modified Capabilities

None. `repo-scaffold` conventions (package layout, exact pins, `bun run check`) are followed, not changed.

## Impact

- Code: new `packages/store`; root `tsconfig.json` already includes `packages/*/src`.
- Dependencies: the five packages above, added with `bun add -E`; `bun.lock` changes.
- Later changes (`project-settings`, `durable-docs`, `inputs`, `references-search`, `model-pools`, `usage-metrics`, `workflow-packs`, `skill-library`) consume the `Database` type, the migrations API, the transaction helper and the outbox API.
- `domain-contracts` (#18) is not merged; this change does not depend on it. Time and sleep are injected so its `Clock` can be passed later without an API change.
