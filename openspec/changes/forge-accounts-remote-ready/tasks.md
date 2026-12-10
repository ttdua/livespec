## 1. Stored report, repository and migration

Blocked by: none

- [ ] 1.1 Move `ScopeReport` to `domain/scope-report.ts` (re-exported from `scope-check.ts`); add `ConnectionScope` and `ListedConnection`, and the report JSON codec with its shape guard
- [ ] 1.2 Extend the `ConnectionRepository` port (`add` returns inserted, `saveReport`, `list` returns `ListedConnection[]`) and the shared repository contract test
- [ ] 1.3 Add migration `202612160000_forge_add_scope_report` with its null-pair `check` and a test that it sorts after every other module migration, the table type, and the Kysely repository changes; update the migration and no-token column tests
- [ ] 1.4 Update `InMemoryConnectionRepository` in `testing.ts` to pass the same contract

## 2. Scope check stores, checks all and publishes

Blocked by: 1

- [ ] 2.1 `check` stores the returned report with `Clock.now()`, publishes `forge.connection-changed` after the write, and stores and publishes nothing on failure
- [ ] 2.2 Add `checkAll` with `SCOPE_CHECK_CONCURRENCY = 4`, in-order outcomes, failure isolation and the empty-list case
- [ ] 2.3 Tests: bounded concurrency with held fakes, 5 stored reports, failure isolation, failing handler logged, no token in rows or logs

## 3. Connections list and connect event

Blocked by: 1

- [ ] 3.1 `connect` publishes `forge.connection-changed` only when a new connection was inserted; `list()` returns `ListedConnection[]` from one query
- [ ] 3.2 Tests: list makes no `gh`/`tea`/forge/token call and includes reports, never-checked entries, connect twice publishes once, restart survival

## 4. Composition and wiring

Blocked by: 2, 3

- [ ] 4.1 Wire `bus`, `ids` (and `repo`, `clock` for the scope check) into `createForgeConnections` and `createScopeCheck` in `apps/web/src/lib/server/composition/wire.ts`
- [ ] 4.2 Run `bun run check`; update the composition tests under `tests/web/composition/` that construct the services
