# forge-accounts-remote-ready Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Store the last scope report of every forge connection, list it without a forge call, check all connections with bounded concurrency, and publish `forge.connection-changed`.

**Architecture:** Two nullable columns on `forge_connections` behind an extended `ConnectionRepository` port (Kysely + in-memory, one contract test). `ScopeCheck` and `ForgeConnections` write through the port, then call `publishAfterCommit` with the existing `EventBus`. Wiring adds `bus` and `ids` to both services.

**Tech Stack:** TypeScript, Bun test, Kysely/SQLite, `@livespec/contracts` (`publishAfterCommit`, `InMemoryEventBus`, `ManualClock`, `SequentialIdGenerator` fakes).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `ScopeReport` | modified (moved) | unchanged union `ok \| missing{missing,fix} \| unknown{reason}`, now in `domain/scope-report.ts`, re-exported from `services/scope-check.ts` | public |
| `ConnectionScope` | new | `{ readonly report: ScopeReport; readonly checkedAt: Date }` | public |
| `ListedConnection` | new | `Connection & { readonly scope?: ConnectionScope }` | public |
| `ConnectionRepository.add` | modified | `add(c: Connection): Promise<boolean>` (true when inserted) | public |
| `ConnectionRepository.saveReport` | new | `saveReport(ref: AccountRef, report: ScopeReport, checkedAt: Date): Promise<boolean>` (true when a row was updated) | public |
| `ConnectionRepository.list` | modified | `list(): Promise<readonly ListedConnection[]>` | public |
| `forge_connections` columns | modified | `scope_report: string \| null` (JSON), `scope_checked_at: number \| null` (ms); both null or both set; migration `202612160000_forge_add_scope_report` | no |
| `ScopeCheck.checkAll` | new | `checkAll(cs: readonly Connection[], opts?: { workflow?: boolean }): Promise<readonly CheckOutcome[]>` | public |
| `CheckOutcome` | new | `{ readonly ref: AccountRef; readonly result: Result<ScopeReport, ForgeErrorCode> }` | public |
| `SCOPE_CHECK_CONCURRENCY` | new | `const 4`; `createScopeCheck` takes optional `concurrency?: number` | public |
| `createScopeCheck` deps | modified | adds `repo: ConnectionRepository`, `clock: Clock`, `bus: EventBus`, `ids: IdGenerator` | public |
| `createForgeConnections` deps | modified | adds `bus: EventBus`, `ids: IdGenerator` | public |
| `ForgeConnections.list` | modified | `list(): Promise<readonly ListedConnection[]>` | public |

---

## Task 1: Stored report, repository and migration — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Normal
**Blocked by:** none
**Files:** create `packages/forge/src/domain/scope-report.ts` (+ `.test.ts`); modify `packages/forge/src/services/scope-check.ts` (type re-export only), `src/ports.ts`, `src/store/schema.ts`, `src/store/connection-repository.ts`, `src/store/connection-repository.test.ts`, `src/store/in-memory-repository.test.ts`, `src/testing.ts`, `src/index.ts` (export `domain/scope-report.ts`), `packages/forge/test/repository-contract.ts`

- [ ] **Step 1:** Write failing tests: codec round-trips `ok`, `missing`, `unknown`; guard rejects unknown JSON shapes (returns `undefined`).
- [ ] **Step 2:** Create `domain/scope-report.ts` with `ScopeReport`, `ConnectionScope`, `ListedConnection`, `encodeReport`, `decodeReport`; re-export `ScopeReport` from `scope-check.ts`.
- [ ] **Step 3:** Extend `repository-contract.ts`: `add` returns true then false; `saveReport` stores and replaces; unknown ref returns false and lists nothing; `list` returns `scope` for checked and none for unchecked, ordered by instant then ref; corrupt stored JSON lists without `scope`.
- [ ] **Step 4:** Extend the port, add the migration, table type and Kysely repository (`list` stays one query); add a `check ((scope_report is null) = (scope_checked_at is null))` constraint; update migration test (applied list now has both migrations; add a test that the name sorts after every other module migration (see `packages/durable-docs/src/store/migration.test.ts`); column list gains `scope_report`, `scope_checked_at`; no token column).
- [ ] **Step 5:** Update `InMemoryConnectionRepository`; run `bun test packages/forge`; commit `feat(forge-accounts-remote-ready): store scope reports on connections`.

---

## Task 2: Scope check stores, checks all and publishes — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Hard
**Blocked by:** Task 1
**Files:** modify `packages/forge/src/services/scope-check.ts`, `scope-check.test.ts`. Events are built in the service as `{ id: ids.next("event"), type: "forge.connection-changed", occurredAt: clock.now(), payload: { connectionKey: ref } }`.

- [ ] **Step 1:** Update the test `setup` to pass `repo`, `clock`, `bus` (`InMemoryEventBus`), `ids`; write failing tests: check stores report and instant; second check replaces; failed check keeps the previous report and publishes nothing; stored report publishes one `forge.connection-changed` with `connectionKey` = ref and a handler sees the new report; failing handler is logged and the check still returns the report; unknown connection stores and publishes nothing; no row column and no recorded log record (serialized fields) contains the token.
- [ ] **Step 2:** Implement store-then-publish in `check`.
- [ ] **Step 3:** Write failing `checkAll` tests: `FakeGhCli.hold()` (5 github accounts with distinct users; in-flight counted from `readToken` entries in `gh.calls`) shows at most 4 in flight for 5 connections and 5 stored reports; failure in the middle yields outcomes in order with the other two stored and two events; empty list makes no call.
- [ ] **Step 4:** Implement `checkAll` as a bounded worker pool over an index counter writing into a pre-sized result array; export `SCOPE_CHECK_CONCURRENCY` and `CheckOutcome`.
- [ ] **Step 5:** Run `bun test packages/forge`; commit `feat(forge-accounts-remote-ready): check all connections with bounded concurrency`.

---

## Task 3: Connections list and connect event — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Normal
**Blocked by:** Task 1
**Files:** modify `packages/forge/src/services/forge-connections.ts`, `forge-connections.test.ts`

- [ ] **Step 1:** Update `setup` with `bus` and `ids`; write failing tests: first connect publishes one event with `connectionKey` and a handler finds the stored connection; connect twice publishes once; connect failures (`not-found`, source failure) publish nothing; `list` after stored reports returns them, never-checked entry has no `scope`; listing makes no `gh` call (`gh.calls` empty after reset), no tea read, no scope/probe call, no token read.
- [ ] **Step 2:** Implement: `connect` uses the `add` boolean, publishes after it; `list` passes through `repo.list()`.
- [ ] **Step 3:** Run `bun test packages/forge`; commit `feat(forge-accounts-remote-ready): publish connection events and list stored reports`.

---

## Task 4: Composition and wiring — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Normal
**Blocked by:** Task 2, Task 3
**Files:** modify `apps/web/src/lib/server/composition/wire.ts` and the tests in `tests/web/composition/` (`wire.test.ts`, `compose.test.ts`, `forge-tokens.test.ts`, `github-forge.test.ts`, `gitea-forge.test.ts`) and `tests/web/mcp-route.test.ts` that build these services; put the restart test next to the connect-and-get restart test in `compose.test.ts`

- [ ] **Step 1:** Write a failing composition test: connect and check through the container, dispose, rebuild on the same database, list returns the report; a subscribed handler received `forge.connection-changed`.
- [ ] **Step 2:** Pass `bus: r.resolve(EventBusToken)` and `ids: r.resolve(IdGeneratorToken)` to `createForgeConnections`; bind `ScopeCheckToken` with `repo`, `clock`, `bus`, `ids` added.
- [ ] **Step 3:** Run `bun run check`; fix typecheck, lint and format fallout; optionally note #112 (flaky `github-scopes` port test) if it fails again, without changing it here.
- [ ] **Step 4:** Commit `feat(forge-accounts-remote-ready): wire the event bus into forge services`.

---

## Scenario → test

- Connect a discovered account → `forge-connections.test.ts` "Connect a discovered account"
- Connect twice → `forge-connections.test.ts` "Connect twice publishes once"
- Unknown reference → `forge-connections.test.ts` "Unknown reference"
- Connection survives a restart → composition test (Task 4 Step 1) and `connection-repository.test.ts`
- Connect publishes → `forge-connections.test.ts` "Connect publishes"
- Check stores the report → `scope-check.test.ts` "Check stores the report"
- Newer report replaces the older → `scope-check.test.ts` "Newer report replaces the older"
- Failed check keeps the last report → `scope-check.test.ts` "Failed check keeps the last report"
- Report survives a restart → composition test (Task 4 Step 1)
- Unknown connection → `scope-check.test.ts` "Unknown connection"
- Stored report holds no token → `scope-check.test.ts` "Stored report holds no token"
- List returns the last reports → `forge-connections.test.ts` "List returns the last reports"
- Never checked → `forge-connections.test.ts` "Never checked"
- Listing calls no forge → `forge-connections.test.ts` "Listing calls no forge"
- Bounded concurrency → `scope-check.test.ts` "Bounded concurrency"
- One failure does not stop the others → `scope-check.test.ts` "One failure does not stop the others"
- Empty list → `scope-check.test.ts` "Empty list"
- Stored report publishes → `scope-check.test.ts` "Stored report publishes"
- Check all publishes per report → `scope-check.test.ts` "Check all publishes per report"
- Failed check publishes nothing → `scope-check.test.ts` "Failed check publishes nothing"
- Failing handler → `scope-check.test.ts` "Failing handler"
