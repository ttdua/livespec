## Context

`packages/forge` holds `forge_connections` (ref, forge, host, user, tea_login, base_url, created_at) behind `ConnectionRepository` (`add`, `get`, `list`), with a Kysely and an in-memory implementation sharing a contract test. `createScopeCheck` returns a `ScopeReport` and stores nothing; `createForgeConnections` lists bare connections. `@livespec/contracts` already defines `forge.connection-changed { connectionKey }`, `EventBus` and `publishAfterCommit`; `projects`, `inputs` and `durable-docs` publish the same way. The approach is in `brainstorm.md`; this file records the technical decisions.

## Goals / Non-Goals

**Goals:**
- Persist the last report and check time per connection; list them in one query.
- `checkAll` with a named concurrency limit and per-connection failure isolation.
- Publish `forge.connection-changed` after the write.

**Non-Goals:**
- The connections screen; periodic checks; any change to how a verdict is computed or to the token rules.

## Decisions

- **Columns, not a table.** Migration `202612160000_forge_add_scope_report` adds `scope_report text` (JSON of the report) and `scope_checked_at integer` (ms epoch), both nullable and set together (a `check` constraint enforces that both are null or both set; the decoder also treats a corrupt `scope_report` as no report). The name sorts after every other module migration, as `migrateToLatest` rejects an older name once a newer one is applied. The report has no token field, so the "no token column" test still holds in spirit; its column list is extended. A second table was rejected: the value is one-to-one without history, and a join adds code for no gain.
- **Domain types.** `ScopeReport` moves to `domain/scope-report.ts` (re-exported from `services/scope-check.ts`); `Connection` stays unchanged and a new `ConnectionScope = { report, checkedAt }` plus `ListedConnection = Connection & { scope?: ConnectionScope }` is what `list()` returns. `get()` keeps returning `Connection`, so token and check paths are untouched.
- **Port.** `ConnectionRepository.add` returns `Promise<boolean>` (inserted), `saveReport(ref, report, checkedAt)` returns `Promise<boolean>` (a row was updated) and `list()` returns `ListedConnection[]`. The Kysely `saveReport` is one `update`; stored JSON is parsed back through a guard that rejects unknown shapes (treated as no report) so a corrupt row cannot break the list.
- **Publish after write.** Single-statement writes need no unit of work, so the services call `publishAfterCommit(bus, [event], logger)` once the awaited write returned, inside the same function; handler failures are logged, never thrown. Events are built from `IdGenerator` and `Clock`.
- **Failed checks store nothing.** A transient failure (`unavailable`, `rate-limited`) must not erase the last known verdict, and an event with unchanged state would trigger useless refreshes.
- **`checkAll`.** Takes `readonly Connection[]`, runs a small bounded pool (`SCOPE_CHECK_CONCURRENCY = 4`, optional `concurrency` dependency override for tests) and returns `readonly CheckOutcome[]` in input order, `CheckOutcome = { ref, result: Result<ScopeReport, ForgeErrorCode> }`. A thrown error from a port is not expected (ports return `Result`), but a worker catches nothing it cannot name: unexpected throws propagate, as for `check`. Each stored report publishes its own event.
- **Constant, not config.** The limit is a protection against bursts against one forge, not a user setting; `AppConfig` stays unchanged.
- **Workflow flag.** `check` and `checkAll` accept the same `workflow` option; a stored report records the verdict of the last check, whichever option it used.

## Risks / Trade-offs

- [A crash between the write and the publish loses an event] → screens re-read on reconnect, as for every publisher.
- [A stored report goes stale] → the screen shows `checkedAt`; "Check again" and `checkAll` refresh it; periodic checks are out of scope.
- [Two overlapping checks of one connection] → last write wins; both publish, which is harmless.
- [Port change breaks other implementers of `ConnectionRepository`] → only the two in-package repositories implement it; the shared contract test covers both.

## Migration Plan

The migration only adds nullable columns, so existing rows list with no `scope` until their first check. Rollback is not needed for data; reverting the code leaves the unused columns in place.
