## Design Summary

`sqlite-store` is the persistence foundation of the livespec workbench (issue ttdua/livespec#17, module `app-shell`, wave 1). Every later stateful change (`project-settings`, `durable-docs`, `inputs`, `references-search`, `model-pools`, `usage-metrics`, `workflow-packs`, `skill-library`) builds its tables, migrations and transactional writes on it.

**Why:** the workbench keeps all workflow state in one SQLite file (D2) and must honour "store first, act after" (principle 4): a restart loses and duplicates nothing. Anything the application decides to do outside the database (push, forge comment, notification) is recorded in the same transaction as the state change and performed only after commit.

**What it delivers** (scope fixed by the issue):

- One SQLite file opened through `bun:sqlite` with WAL, foreign keys and a busy timeout, wrapped in Kysely via `kysely-bun-sqlite-dialect`.
- A migration runner on `kysely/migration`; each module owns its migrations and contributes its table types to one typed `Database` interface.
- A transaction helper; domain events recorded during a unit of work are handed out only once it commits.
- An effects outbox: effects decided inside a transaction are stored there and performed after commit, deduplicated by idempotency key, retried with backoff, and surfaced as failed after three failures in a row.
- A proof test that pi-durable opens the same file through `node:sqlite` with table prefix `pi_`, and both sets of tables coexist.
- Test helpers: a temporary database per test.

**Goals:** later changes add tables and transactional writes without touching this package's internals; the outbox makes side effects crash-safe; tests are isolated and fast.

**Non-goals:** domain tables or aggregates (each owning change adds them); the pi-durable harness itself (`orchestrator`); the `EventBus` port and event catalog (`domain-contracts`); app-data directory resolution and daemon wiring (later `app-shell` work); FTS5 indexes (`references-search`).

**Anti-goals:** an effect from a rolled-back transaction ever running; a crash silently dropping a committed effect; infrastructure types leaking into domain code; a second database file.

**Existing specs touched:** none. `repo-scaffold` (package layout, exact version pinning, `bun run check` gate) is built on, not altered. The new package follows its "Adding a package" convention.

**Finding:** `domain-contracts` (#18) is not merged yet. This change does not import it: domain events are a generic type parameter, and the outbox takes its time and sleep functions as small injected parameters, so later changes can pass the `Clock` from `domain-contracts` without an API change.

## Alternatives Considered

### Alternative A: Outbox only, events published through the outbox
- **Approach**: no separate event collection; every domain event becomes an outbox row and is handled by the dispatcher.
- **Pros**: one mechanism; events also survive a crash.
- **Cons**: every in-process reaction (index updates, live query refresh) pays a write and a dispatcher round trip; contradicts the issue, which lists event collection and the outbox as separate items.
- **Why not chosen**: events and effects have different durability needs; the issue settles them as two mechanisms.

### Alternative B: Per-module migrators with their own migration tables
- **Approach**: each module runs its own `Migrator` with a table such as `kysely_migration_<module>`.
- **Pros**: module ordering is independent.
- **Cons**: no global order, so a migration that references another module's table cannot rely on it existing; several bookkeeping tables; harder to answer "is the database up to date".
- **Why not chosen**: one composed migrator with a global order is simpler and keeps cross-module foreign keys safe.

### Alternative C: Effects performed inside the transaction
- **Approach**: run the effect handler before commit and roll back on failure.
- **Pros**: no outbox table.
- **Cons**: external work cannot be rolled back; a crash after the external call duplicates it; long transactions block the single writer.
- **Why not chosen**: violates "store first, act after".

## Agreed Approach

A new workspace package that owns the connection, migrations, transactions and outbox, with one composed migrator over per-module migration sets and an outbox table written inside the caller's transaction and drained by an in-process dispatcher after commit and at startup. Chosen because it matches the approved scope, the spike already proved the stack, and it keeps events (in-process, after commit) and effects (durable, at-least-once) separate.

## Key Decisions

Settled by the issue (not reopened): Kysely on `bun:sqlite` with `kysely-bun-sqlite-dialect`; WAL, foreign keys, busy timeout; `kysely/migration`; per-module migrations and a composed `Database`; transaction helper with event collection; outbox with idempotency keys, backoff, failure after three consecutive failures; shared file with pi-durable under prefix `pi_`; temporary database per test.

Calls made in this brainstorm (open to correction at the gate):

1. **Package**: `packages/store`, published in the workspace as `@livespec/store`.
2. **Migrations as code, not files read at runtime**: each module exports its migrations as a static record, because the app ships as one compiled binary with no migrations folder on disk.
3. **Global ordering**: migration names carry a sortable prefix so the composed set has one order across modules; names must be unique across modules.
4. **Events** are returned to the caller only after commit; a rolled-back unit of work yields no events.
5. **Outbox delivery is at-least-once**: a crash between performing an effect and recording success can repeat it, so every effect carries an idempotency key that handlers pass on to the external system. Storing a second effect with the same key is a no-op.
6. **After the third consecutive failure** an effect is marked failed, stops retrying, and is reported to a failure listener; it can be retried explicitly. Surfacing it to the user is a later change's job.
7. **Startup recovery**: effects left running by a crash go back to pending when the dispatcher starts.
8. **pi-durable** is a pinned dev dependency used only by the proof test; the runtime wiring belongs to `orchestrator`.

## Open Questions

None. The issue lists no open questions, and the calls above have sensible defaults.
