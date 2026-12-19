# Orchestrator hardening Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** The orchestrator's chat reads, restart sweep, orphan pass, unrouted check and `get_status` cost a bounded number of store queries whatever the history, the routing log types its store failure, and `@livespec/orchestrator/server` stops loading pi-durable.

**Architecture:** An orchestrator-side `routed_attempt` marker (a lagging cache of the routing log, design D1) lets every sweep select its candidates in SQL on its own table and confirm only those, page by page (D2–D5). `@livespec/changes` gains an open-change read (D6); `RoutingLog.get` answers `store-failed` (D7); the runtime moves to a `./runtime` entry (D8).

**Tech Stack:** Bun, TypeScript, Kysely over SQLite, `bun:test`, pi-durable 1.8.0.

## Global Constraints

- Bun only; exact versions; no new dependency.
- Behaviour seen by the user and the model is unchanged; existing tests stay green unless the plan names the change.
- Modules read no other module's tables (D1).
- Sweep page size `SWEEP_PAGE = 100` (spec: "pages of at most 100 messages").
- Query-budget tests compare 1 and 1 000 messages (issue #210 acceptance).
- The SQLite and memory `ChatStore` and `ChangeRepository` pass the same contract suites.
- Logs carry ids and codes only, never message text (`orchestrator` › *Orchestrator tracing and logs*).
- Lint strict for production code; no suppression without an approved `lint/exceptions.json` entry.

## Review Focus

- Crash between the routing record and `markRouted`: the message must be confirmed and marked at the next sweep, with no second Input or record (Task 4 contract case, Task 5 "Crash between the routing and the restart").
- A redirect raises the routing attempt: a message whose marker lags at 2 after a redirect stored at 3, then handed back at 3 and submitted at 3, must be a candidate; `markRouted` with a lower attempt must not lower the marker (Task 4 contract cases).
- Messages stored before the migration (`routed_attempt` null, already routed): the first start marks them without dispatching; the second start reads none (Task 5, upgrade test with rows inserted then the column nulled).
- Pages across projects: the keyset cursor must not skip or repeat the first row of the next project (Task 4 contract case with 2 projects and page size 2).
- `store-failed` from `routing.get` inside `forward` must neither enqueue an Input nor append context (Task 1 test "Routing store fails while forwarding").

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `RoutingErrorCode` (`@livespec/inputs`) | modified | `"invalid-routing" \| "already-routed" \| "routing-not-found" \| "store-failed"` | no |
| `RoutingLog.get` | modified | `get(p: ProjectId, m: string): Async<RoutingRecord, "routing-not-found" \| "store-failed">` | no |
| `ChangeRepository.openByProject` | new | `openByProject(projectId: ProjectId): Promise<readonly Change[]>`, same order as `byProject`, `json_extract(state, '$.stage') <> 'closed'` | no |
| `ChangeRepository.lastStepAt` / `stepsOfKind` | modified | add optional `opts?: StepReadOptions` (`type StepReadOptions = { openOnly?: boolean }`, exported from `server/ports.ts`; named during Task 2 to share the shape); with `openOnly` the join filters the same predicate | no |
| `ChangesService.listOpenChanges` | new | `listOpenChanges(projectId: ProjectId): Promise<readonly ChangeRow[]>`, span `changes.listOpenChanges` | no |
| `@livespec/orchestrator/runtime` | new | package export `"./runtime": "./src/runtime/index.ts"` exporting `openOrchestratorRuntime`, `OrchestratorRuntime`, `OrchestratorRuntimeDeps`, `isolatedAuthContext`, `modelUnavailable`, `unavailableModelSource`, `ModelUnavailable`, `ModelUnavailableReason`, `OrchestratorModelSource`, `ReadyModel` | no (workspace-internal) |
| `@livespec/orchestrator/server` | modified | drops the exports listed for `./runtime` | no |
| Migration `202701010000_orchestrator_routed_attempt` | new | `alter table orchestrator_chat_messages add column routed_attempt integer`; partial indexes on `orchestrator_chat_messages (project_id, seq)`: `orchestrator_chat_unrouted` where `author = 'user' and routed_attempt is null`, `orchestrator_chat_handed_back` where `author = 'user' and handed_back_attempt is not null`, `orchestrator_chat_unsubmitted` where `author = 'user' and submitted_attempt = 0`; the name sorts after `202612310000_shapings_change_issues` | no |
| `ChatMessagesTable.routed_attempt` | new | `routed_attempt: number \| null` — routing attempt of the latest record the orchestrator stored | no |
| `PendingCursor` | new | `type PendingCursor = Readonly<{ projectId: ProjectId; seq: number }>`; rows strictly after it in `(project_id, seq)` order | no |
| `PageOf<T>` | new | `type PageOf<T> = Readonly<{ items: readonly T[]; next?: PendingCursor }>`; `next` absent when fewer than `limit` items were read | no |
| `ChatStore.markRouted` | new | `markRouted(p: ProjectId, items: readonly { id: string; attempt: number }[]): Promise<void>`; one `update` with `case id when … then … end` for the per-item attempt, `where project_id = ? and id in (…) and coalesce(routed_attempt, 0) < case …`; raises only; empty input → no query | no |
| `ChatStore.handedBackAmong` | new | `handedBackAmong(p: ProjectId, items: readonly { id: string; attempt: number }[]): Promise<ReadonlySet<string>>`; one `select id, handed_back_attempt … where id in (…)`, compared per item in code; empty input → empty set, no query | no |
| `ChatStore.pendingThreadRepliesPage` | new (Task 4) | `pendingThreadRepliesPage(page: { after?: PendingCursor; limit: number }): Promise<PageOf<ChatMessage>>`; user messages with a thread, `routed_attempt` null, `submitted_attempt = 0`, `handed_back_attempt` null | no |
| `ChatStore.pendingSubmissions` | modified | `pendingSubmissions(p: ProjectId): Promise<readonly PendingSubmission[]>` (one project, attempt filter in SQL); the project argument becomes required in Task 5 | no |
| `ChatStore.pendingSubmissionsPage` | new (Task 4) | `pendingSubmissionsPage(page: { after?: PendingCursor; limit: number }): Promise<PageOf<PendingSubmission>>` (all projects, same selection) | no |
| `ChatStore.routingCandidates` | new (Task 4) | `routingCandidates(p: ProjectId, page: { after?: PendingCursor; limit: number }): Promise<PageOf<{ id: string; attempt: number }>>`; user messages with `submitted_attempt > 0`, `submitted_attempt >= coalesce(handed_back_attempt, 1)`, and (`routed_attempt is null` or `handed_back_attempt is not null and routed_attempt <= handed_back_attempt`); read as two keyset reads, one per branch and each on its partial index, merged by `(project_id, seq)` in code and cut at `limit`; `attempt = coalesce(handed_back_attempt, 1)` | no |
| `ChatStore.submittedMessages`, unpaged `pendingThreadReplies()` | removed (Task 5) | replaced by `routingCandidates` and `pendingThreadRepliesPage` once their callers move | no |
| `markRoutedFromLog` | new (Task 5) | `markRoutedFromLog(deps: Pick<OrchestratorDeps, "routing" \| "chat">, projectId: ProjectId, ids: readonly string[]): Promise<ReadonlySet<string>>` in `server/routed-marker.ts`; one `routing.list`, one `markRouted`; returns the ids found routed | no |
| `SWEEP_PAGE` | new | `export const SWEEP_PAGE = 100` in `packages/orchestrator/src/server/sweep.ts` | no |

---

## Task 1: Typed store failure on the routing log read — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/inputs/src/domain/values.ts`, `packages/inputs/src/server/routing-log.ts`
- Test: `packages/inputs/src/server/routing-log.test.ts`
- Modify: `packages/orchestrator/src/server/forward.ts`, `server/fallback.ts`, `server/hand-back.ts`, `server/redirect.ts`, `server/tools/route-message.ts`, `server/orchestrator-service.ts` (error unions)
- Test: `packages/orchestrator/src/server/forward.test.ts`, `server/tools/route-message.test.ts`
- Modify: `apps/web/src/lib/server/composition/orchestrator-adapters.ts` (`AppendRouteCode` with `store-failed`; required), `packages/orchestrator/src/server/ports.ts` (`appendContextAndRoute` union)
- Test: `packages/orchestrator/src/server/fallback.test.ts`, `server/hand-back.test.ts`, `server/redirect.test.ts`

**Interfaces:**
- Produces: `RoutingErrorCode`, `RoutingLog.get` (Contracts).

- [ ] **Step 1: Failing tests in `routing-log.test.ts`** — `describe("routing record read")`: test `Missing record` (`get(P1, "m-9")` → `routing-not-found`); test `Store failure is not a missing record`: build the log with `repos` whose `routing.find` throws `new Error("disk")`, assert result code `store-failed` and `t.logger` holds exactly one `error` entry whose fields include `projectId: "p-1"`, `messageId: "m-1"` and the error message `disk` in its own field.
- [ ] **Step 2: Run** `bun test packages/inputs/src/server/routing-log.test.ts` — expected: the store-failure test FAILS (exception thrown).
- [ ] **Step 3: Implement** `store-failed` in `RoutingErrorCode`; `get` wraps `repos(db).routing.find` in `try`, logs `routing read failed` with `{ projectId, messageId, errorName, errorMessage }` at `error`, answers `err(domainError("store-failed", "the routing record could not be read", { projectId: p, messageId: m }))`.
- [ ] **Step 4: Failing test in `forward.test.ts`** — `Routing store fails while forwarding`: deps whose `routing.get` answers `store-failed`; `routeMessage` `attach` of `msg-6` to started `c1` → `failed`/`store-failed`, `s1` Inputs empty, `s.routing.get(P1, "msg-6")` is `routing-not-found`. Replace the cast-based test `a failing routing log is an error, not an unrouted message` in `route-message.test.ts` by a typed `store-failed` stub (no `as unknown as`). Add one test each: `routeFallback` with a `store-failed` read writes no `reply` record and returns `store-failed` (`fallback.test.ts`); `handBack` returns `store-failed`, not `not-attached` (`hand-back.test.ts`); `redirectMessage` returns `store-failed` (`redirect.test.ts`).
- [ ] **Step 5: Implement** pass-through: in `forward.ts`, `if (!existing.ok && existing.error.code === "store-failed") return existing;` before the attempt; in `route-message.ts` replace the `code: string` lines by `if (!existing.ok && existing.error.code === "store-failed") return existing;`; same guard in `fallback.ts`, `hand-back.ts` (before `not-attached`) and `redirect.ts` (already returns any failure). Widen the touched `Async<…>` unions, `ChangesPort.appendContextAndRoute` and the adapter's `AppendRouteCode` with `"store-failed"`.
- [ ] **Step 6: Run** `bun run typecheck && bun test packages/inputs packages/orchestrator tests/web/composition` — PASS; `rg "code: string" packages/orchestrator/src/server/tools/route-message.ts` — no match.
- [ ] **Step 7: Commit** `feat(inputs): type the routing record read's store failure`.

---

## Task 2: Open change list read — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/changes/src/server/ports.ts`, `store/change-repository.ts`, `fakes/repository.ts`, `testing/repository-contract.ts`, `server/reads.ts`, `server/changes-service.ts`
- Test: `packages/changes/src/server/reads.test.ts`
- Modify: `apps/web/src/lib/server/composition/orchestrator-adapters.ts`
- Test: `tests/web/composition/orchestrator-adapters.test.ts`

**Interfaces:**
- Produces: `ChangeRepository.openByProject`, `lastStepAt`/`stepsOfKind` `openOnly`, `ChangesService.listOpenChanges` (Contracts).

- [ ] **Step 1: Contract cases** in `testing/repository-contract.ts`: `openByProject skips closed changes, keeps order` (not-started, started, merged, abandoned → first two, creation order); `lastStepAt and stepsOfKind with openOnly skip closed changes`.
- [ ] **Step 2: Failing reads tests** in `reads.test.ts` — `Same rows as the full list` (the four changes; `listOpenChanges` equals `listChanges` filtered to non-closed, same order); `Closed changes add no query` (2 open + 1 closed, then + 49 more closed: equal `counting.count()` deltas, one call per signal source each); `Dependency on a merged change` (status equals its `listChanges` row); `Unknown project` → `[]`.
- [ ] **Step 3: Run** `bun test packages/changes` — FAIL (method missing).
- [ ] **Step 4: Implement** `openByProject` (`where(sql\`json_extract(state, '$.stage')\`, "<>", "closed")`), `openOnly` joins, and `listOpenChanges` in `reads.ts` mirroring `listChanges` over `openByProject` with `openOnly` reads; trace as `changes.listOpenChanges` in `changes-service.ts`. Extract the shared row-building part of `listChanges` into one private function used by both, so the two reads cannot diverge.
- [ ] **Step 5: Adapter** — `changesPortOf(...).listOpen` maps `listOpenChanges` rows; tests in `orchestrator-adapters.test.ts`: `Closed changes add no query` (store queries of `listOpen` with 1 vs 50 closed changes: equal) and `Status of the project` over the real adapter (a started change, a merged change, an open Shaping and an open question: units hold the started change and the Shaping, not the merged one).
- [ ] **Step 6: Run** `bun run typecheck && bun test packages/changes tests/web/composition` — PASS.
- [ ] **Step 7: Commit** `perf(changes): read a project's open changes without its closed ones`.

---

## Task 3: `./runtime` entry of the orchestrator package — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Create: `packages/orchestrator/src/runtime/index.ts`
- Modify: `packages/orchestrator/package.json`, `packages/orchestrator/src/server/index.ts`
- Modify: `apps/web/src/lib/server/composition/wire-orchestrator.ts`, `wire-orchestrator-providers.ts`, `tests/web/composition/wire-orchestrator.test.ts`
- Test: `tests/repo/orchestrator-entries.test.ts`

**Interfaces:**
- Produces: `@livespec/orchestrator/runtime` (Contracts).

- [ ] **Step 1: Failing tests** in `orchestrator-entries.test.ts`: `Entries resolve` imports four entries; `Server entry does not load pi-durable`: for each of `@livespec/orchestrator` and `@livespec/orchestrator/server`, `Bun.spawnSync([process.execPath, "-e", \`await import("${entry}"); console.log(JSON.stringify(Object.keys(require.cache)))\`], { cwd: <repo root> })`, parse stdout, expect no key containing `/@earendil-works/`; positive control: the same for `@livespec/orchestrator/runtime` lists such keys (measured before the change: root 0, `./server` 133); `Only the composition root imports the runtime`: scan `apps/**/*.ts`, `apps/**/*.svelte`, `packages/**/src/**/*.ts` (non-test) for `@livespec/orchestrator/runtime`, every hit under `apps/web/src/lib/server/composition/`.
- [ ] **Step 2: Run** `bun test tests/repo/orchestrator-entries.test.ts` — FAIL (entry missing, server loads pi-durable).
- [ ] **Step 3: Implement** the entry and export; remove the re-exports from `server/index.ts`; update the three importers.
- [ ] **Step 4: Run** `bun run typecheck && bun test tests/repo tests/web/composition` — PASS.
- [ ] **Step 5: Commit** `refactor(orchestrator): split the pi-durable runtime into its own entry`.

---

## Task 4: Routed attempt marker and bounded chat store reads — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Modify: `packages/orchestrator/src/store/migrations.ts`, `store/schema.ts`, `store/chat-repository.ts`, `src/ports.ts`
- Modify: `packages/orchestrator/src/testing/memory-repository.ts`, `testing/repository-contract.ts`
- Test: `packages/orchestrator/src/store/migrations.test.ts`, `store/chat-repository.test.ts`, `testing/memory-repository.test.ts` (run the contract)

**Interfaces:**
- Produces: `ChatMessagesTable.routed_attempt`, `PendingCursor`, `PageOf<T>`, `markRouted`, `handedBackAmong`, `pendingThreadRepliesPage`, `pendingSubmissions(p)`, `pendingSubmissionsPage`, `routingCandidates` (Contracts). Additive only: `submittedMessages`, the unpaged `pendingThreadReplies()` and the all-projects `pendingSubmissions()` stay until Task 5 moves their callers, so no caller changes here.

- [ ] **Step 1: Migration test** — after migrating, `pragma table_info(orchestrator_chat_messages)` lists `routed_attempt` and `pragma index_list` lists the three indexes; `migrateToLatest` over a store already migrated with every module of the composition root (as `tests/web/composition/compose.test.ts` builds it) applies the new migration without an ordering error; `EXPLAIN QUERY PLAN` shows `pendingThreadRepliesPage` and the never-routed read of `routingCandidates` using `orchestrator_chat_unrouted`, the handed-back read of `routingCandidates` using `orchestrator_chat_handed_back`, and `pendingSubmissions(p)` using `orchestrator_chat_unsubmitted` or `orchestrator_chat_handed_back`.
- [ ] **Step 2: Contract cases** (added; the `submittedMessages` and unpaged `pendingThreadReplies` cases stay until Task 5 removes those methods):
  - `markRouted raises only`: mark 3 then 2 → a candidate check at attempt 3 treats it as routed.
  - `pending thread replies exclude routed, submitted and handed-back ones`: four thread replies (plain, marked routed, submitted, handed back) plus an orchestrator thread message → only the plain one.
  - `pages across projects neither skip nor repeat`: 3 messages in P1 and 2 in P2, `limit: 2` → pages `[P1 1,2]`, `[P1 3, P2 1]`, `[P2 2]` with `next` absent on the last.
  - `pending submissions filter attempts in the store`: the current "pending submissions follow the attempt" cases, for `pendingSubmissions(P1)` and `pendingSubmissionsPage`.
  - `routing candidates`: submitted unmarked → candidate at 1; marked 1 → not; handed back at 2 and submitted at 2 with marker 1 → candidate at 2; marker 2 and handed back at 2 → candidate; marker 2, handed back at 3 and submitted at 3 (marker lagging behind a redirect) → candidate at 3; after `markRouted(…, 3)` with no hand-back at 3 → not; never submitted → not.
  - `handed back among`: three items, one marked at its attempt → set of that id; empty input → empty set.
- [ ] **Step 3: Run** `bun test packages/orchestrator/src/store packages/orchestrator/src/testing` — FAIL.
- [ ] **Step 4: Implement** the migration, the SQLite store (keyset: `where (project_id > :p) or (project_id = :p and seq > :s)`, `order by project_id, seq`, `limit :limit`; references through the existing `withRefs`, now bounded by the page; `markRouted` and `handedBackAmong` as in Contracts) and the memory store with the same semantics.
- [ ] **Step 5: Run** `bun run typecheck && bun test packages/orchestrator` — PASS with no caller changed.
- [ ] **Step 6: Commit** `feat(orchestrator): routed attempt marker and paged chat store reads`.

---

## Task 5: Bounded restart sweep, orphan pass and unrouted check — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4
**Difficulty:** Hard
**Blocked by:** Task 1, Task 4

**Files:**
- Create: `packages/orchestrator/src/server/sweep.ts` (`SWEEP_PAGE`, the paged loop helper), `server/routed-marker.ts` (`markRoutedFromLog`)
- Modify: `packages/orchestrator/src/server/thread.ts`, `server/hand-back.ts`, `server/fallback.ts`, `server/tools/route-message.ts`, `server/forward.ts`, `server/redirect.ts`, `runtime/run-entries.ts`, `runtime/reconcile.ts`, `src/ports.ts`, `store/chat-repository.ts`, `testing/memory-repository.ts`, `testing/repository-contract.ts` (removals)
- Create test: `packages/orchestrator/src/server/sweep.test.ts`, `runtime/reconcile.test.ts`
- Test: `packages/orchestrator/src/server/thread.test.ts`, `runtime/invariant.test.ts`

**Interfaces:**
- Consumes: Task 4's `ChatStore` methods and `PageOf`; Task 1's `store-failed`.
- Produces: `SWEEP_PAGE`; `markRoutedFromLog` (Contracts); `forEachPage<T>(read: (after?: PendingCursor) => Promise<PageOf<T>>, handle: (items: readonly T[]) => Promise<void>): Promise<void>` in `server/sweep.ts`.

- [ ] **Step 1: Failing marker tests** — for each write path (`thread` reply routing, `routeFallback` record and redirect, `route_message` record and redirect, `forward` not-started append, user `redirectMessage`): after the call, `routingCandidates(P1, { limit: 100 })` does not list the message once it is submitted, and `pendingThreadRepliesPage` does not list a routed reply.
- [ ] **Step 2: Implement** `markRouted(projectId, [{ id, attempt: routingAttempt(record) }])` after each successful store, in the five files; every `already-routed` replay (in `thread.ts`'s `recorded` and the change-thread branch, `fallback.ts`'s "routed between read and write", `route-message.ts` through `appendContextAndRoute`) calls `markRoutedFromLog(deps, projectId, [id])` instead; a throw of `routing.list` inside it propagates like any other `routing.list` failure. `hand-back.ts` also calls `markRouted` with the record's attempt it already holds.
- [ ] **Step 3: Failing budget tests** (`thread.test.ts`, `reconcile.test.ts`, `invariant.test.ts`), each seeding through the service and measuring `s.storeQueries` alone (it wraps the shared db, so it already counts the routing log's queries):
  - `Restart cost does not grow with routed replies` — 1 and 1 000 routed thread replies plus one unrouted: `resumePending` routes the unrouted reply each time; a second `resumePending` runs the same count for 1 and 1 000.
  - `Crash between the routing and the restart` — record the reply's routing through `routing.record` directly (no `markRouted`), run `resumePending` twice: no new Input or record; second run's count equals a run with no thread reply.
  - `Upgrade: routed messages without a marker` — routed replies and submitted top-level messages with `routed_attempt` set to null by SQL: first start marks them and dispatches nothing; second start's count equals an empty store's.
  - `Pending read cost does not grow with submitted messages` — `pendingSubmissions(P1)` with 1 vs 1 000 submitted routed messages and one pending: same count, only the pending one.
  - `Unrouted check in fixed queries` — `unroutedOf` over 1 and 20 routed messages, some handed back: same count, the handed-back ones returned.
  - `Orphan pass cost does not grow with routed history` — idle conversation, 1 vs 1 000 routed submitted messages and one unrouted: `routeOrphans` routes it `reply`/`orchestrator run failed`, posts one failure message, same count.
- [ ] **Step 4: Implement** `forEachPage` and `SWEEP_PAGE`; `resumePending`: `pendingThreadRepliesPage` pages → grouped by project, one `markRoutedFromLog` per project of the page, `dispatchUserMessage` for the ids it did not find routed; then `pendingSubmissionsPage` pages → `submitToConversation`. `unroutedOf`: one `routing.list`, one `handedBackAmong`. `routeOrphans`: `routingCandidates` pages → `unroutedOf` per page, `markRouted` for the routed ones, collect orphans, then post once and route each as today. Then remove `submittedMessages`, the unpaged `pendingThreadReplies()` and the all-projects `pendingSubmissions()` from `ChatStore`, both stores and their contract cases.
- [ ] **Step 5: Run** `bun test packages/orchestrator tests/web` — PASS, including the existing thread, wake, reconcile, run-watch and invariant tests.
- [ ] **Step 6: Commit** `perf(orchestrator): restart sweep and orphan pass read only unrouted candidates`.

---

## Task 6: Whole-change gate — implements 6

**Covers:** 6.1
**Difficulty:** Easy
**Blocked by:** Task 2, Task 3, Task 5

**Files:** none beyond fixes the gate requires.

- [ ] **Step 1: Run** `bun run check` — every step passes.
- [ ] **Step 2: Run** `CHROME_HEADLESS_SHELL_PATH=… bun run test:journeys:replay` — all journeys pass; `git status .e2e/cache` shows no change.
- [ ] **Step 3: Commit** fixes, if any, as `fix(orchestrator): …`.

---

## Scenario → test

- orchestrator › Orchestrator package › Entries resolve → `tests/repo/orchestrator-entries.test.ts` "Entries resolve" (Task 3)
- orchestrator › Orchestrator package › Server entry does not load pi-durable → `tests/repo/orchestrator-entries.test.ts` "Server entry does not load pi-durable" (Task 3)
- orchestrator › Orchestrator package › Only the composition root imports the runtime → `tests/repo/orchestrator-entries.test.ts` "Only the composition root imports the runtime" (Task 3)
- orchestrator › Orchestrator package › Migrations create the tables → `packages/orchestrator/src/store/migrations.test.ts` (existing, plus the `routed_attempt` check, Task 4)
- orchestrator › Forwarding › Same message id in two projects → `server/forward.test.ts` (existing)
- orchestrator › Forwarding › Forwarded text is unchanged → `server/forward.test.ts` (existing)
- orchestrator › Forwarding › Replay of a context append → `server/forward.test.ts` (existing)
- orchestrator › Forwarding › Routing store fails while forwarding → `server/forward.test.ts` "Routing store fails while forwarding" (Task 1)
- orchestrator › Thread replies › Reply under a started change is forwarded verbatim → `server/thread.test.ts` (existing)
- orchestrator › Thread replies › Reply under a change not started amends its context → `server/thread.test.ts` (existing)
- orchestrator › Thread replies › Reply under a closed change goes to the orchestrator → `server/thread.test.ts` (existing)
- orchestrator › Thread replies › Thread reply after a restart → `server/thread.test.ts` (existing)
- orchestrator › Thread replies › Restart cost does not grow with routed replies → `server/thread.test.ts` (Task 5)
- orchestrator › Thread replies › Crash between the routing and the restart → `server/thread.test.ts` (Task 5)
- orchestrator › Waking › Idle conversation starts a run → `runtime/wake.test.ts` (existing)
- orchestrator › Waking › Busy conversation takes the message at the next round → `runtime/wake.test.ts` (existing)
- orchestrator › Waking › Pending message after a restart → `runtime/wake.test.ts` (existing)
- orchestrator › Waking › Handed-back message after a restart → `runtime/wake.test.ts` (existing)
- orchestrator › Waking › Pending read cost does not grow with submitted messages → `server/thread.test.ts` (Task 5)
- orchestrator › One routing record › Model routes the message → `runtime/invariant.test.ts` (existing)
- orchestrator › One routing record › Model forgets to route → `runtime/invariant.test.ts` (existing)
- orchestrator › One routing record › Run fails → `runtime/invariant.test.ts` (existing)
- orchestrator › One routing record › Handed-back message left unrouted → `runtime/invariant.test.ts` (existing)
- orchestrator › One routing record › Unrouted check in fixed queries → `runtime/invariant.test.ts` (Task 5)
- orchestrator › One routing record › Orphan pass cost does not grow with routed history → `runtime/reconcile.test.ts` (Task 5)
- orchestrator › Project status › Status of the project → `server/project-status.test.ts` (existing) and `tests/web/composition/orchestrator-adapters.test.ts` "Status of the project" (Task 2)
- orchestrator › Project status › Closed changes add no query → `tests/web/composition/orchestrator-adapters.test.ts` (Task 2)
- change-lifecycle › Open change list read › Same rows as the full list → `packages/changes/src/server/reads.test.ts` (Task 2)
- change-lifecycle › Open change list read › Closed changes add no query → `packages/changes/src/server/reads.test.ts` (Task 2)
- change-lifecycle › Open change list read › Dependency on a merged change → `packages/changes/src/server/reads.test.ts` (Task 2)
- change-lifecycle › Open change list read › Unknown project → `packages/changes/src/server/reads.test.ts` (Task 2)
- inputs › Routing record read › Missing record → `packages/inputs/src/server/routing-log.test.ts` (Task 1)
- inputs › Routing record read › Store failure is not a missing record → `packages/inputs/src/server/routing-log.test.ts` (Task 1)
