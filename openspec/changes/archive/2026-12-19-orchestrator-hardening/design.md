## Context

`brainstorm.md` holds the agreed approach (an orchestrator-side routed marker) and the alternatives. This document records how it is built.

Current state, from the code:

- `ChatStore.pendingThreadReplies()` (`store/chat-repository.ts`) returns every user message with a thread, of every project; `resumePending` (`server/thread.ts`) groups them by project and calls `routing.list(projectId, ids)` with all ids, then dispatches those without a record.
- `ChatStore.pendingSubmissions(p?)` selects user messages that are top-level or handed back, then filters `submitted_attempt < coalesce(handed_back_attempt, 1)` in JavaScript; `withRefs` reads references with `message_id in (...)` over every selected row.
- `unroutedOf` (`runtime/run-entries.ts`) reads the run's routing records in one `routing.list`, then calls `ChatStore.isHandedBack` once per message that has a record. It is used by the `onYield` nudge, the `afterRun` fallback, the run watch and `routeOrphans` (`runtime/reconcile.ts`, over `submittedMessages`, which grows with history).
- `changesPortOf(...).listOpen` (`apps/web/.../orchestrator-adapters.ts`) calls `listChanges(projectId)`, which hydrates every change, its dependencies, waits, signals and last step times, then drops the closed ones.
- `RoutingLog.get` (`packages/inputs/src/server/routing-log.ts`) answers `routing-not-found`; a store exception propagates as a throw. `route-message.ts` widens the code to `string` to guard a case that cannot occur as typed.
- `packages/orchestrator/src/server/index.ts` re-exports `openOrchestratorRuntime`, the model source and `isolatedAuthContext` from `src/runtime/`. A probe import of `./server` loads 50 `@earendil-works/pi-durable` modules; importing every other `./server` module loads none.
- The change's state is JSON text in `change.state`; there is no stage column.

Constraints: modules share only ids and public APIs (no cross-module table reads); one migration per module change; repository contract suites must pass for SQLite and memory implementations; behaviour is unchanged.

## Goals / Non-Goals

**Goals:**
- Restart sweep, orphan pass, pending reads and the unrouted check run a number of store queries bounded independently of chat history size.
- `get_status` for a project runs one query per table whatever the number of closed changes.
- `RoutingLog.get` types its store failure; no `code: string` widening remains.
- Importing `@livespec/orchestrator/server` loads no `@earendil-works/*` module.

**Non-Goals:**
- The orchestrator's model context and compaction (`orchestrator-context`, #261).
- Chat UI paging (`ui-chat-paging`, #262).
- `shapings.listOpen`, which has the same read-all-then-filter shape (#263).
- `undelivered()` and `clearPendingScopeDecisions()`: their rows are deleted once handled, so they do not grow with history.

## Decisions

### D1. `routed_attempt` marker on the orchestrator's message row

A new nullable column `routed_attempt` on `orchestrator_chat_messages`: the routing attempt number (`routingAttempt(record)`, so 2 plus the redirects) of the latest routing record the orchestrator knows was stored for the message. Every routing write of the application goes through orchestrator code (`route_message`, the thread reply routing, the fallback, the user redirect, the not-started forward), and each calls `ChatStore.markRouted(p, items)` after the routing log stored the record or redirect. A replay answered `already-routed` carries no record, so it goes through one helper, `markRoutedFromLog(deps, projectId, ids)`, which reads the records with `routing.list` and marks them; the sweeps use the same helper to repair lagging markers. `markRouted` only raises the value, in one `update … set routed_attempt = case id when … end where project_id = ? and id in (…) and coalesce(routed_attempt, 0) < case id … end`.

From the marker, the orchestrator derives, on its own table:

- **pending thread reply**: a user message with a thread, `routed_attempt` null, `submitted_attempt = 0`, `handed_back_attempt` null;
- **possibly unrouted** (orphan candidate): submitted at its current attempt, and `routed_attempt` null or (`handed_back_attempt` not null and `routed_attempt <= handed_back_attempt`: a hand-back at or after the last known routing). The two branches are read separately, each on its own partial index, and merged in code. With `<=` rather than `=`, a marker that lags behind a redirect still makes the message a candidate, so a lagging marker never hides an unrouted message.

The marker is a cache of a fact owned by the routing log. It is written after the record, in a separate unit (the record lives in the inputs module's unit), so it can only lag: a lagging marker makes a routed message look unrouted, never the reverse. Every read that uses it confirms candidates with `routing.list` and repairs the marker of those found routed, so a crash between the record and the mark heals at the next sweep. Writes that bypass the orchestrator (the development fixture's `chatRoute`) only cause such a repair.

- Why over a join with the inputs routing table: the join couples two modules' schemas (brainstorm, Alternative A).
- Why one marker over separate "app routed" and "routed through" values: one rule covers thread replies and orphans, with no watermark to keep consistent.

### D2. Upgrade without a backfill migration

The migration adds the column and three partial indexes. Rows stored before it have `routed_attempt` null, so they are candidates once: the first start reads them in pages, confirms each page with one `routing.list`, marks the routed ones in one statement per page and handles only the rest. The first start after the upgrade costs one pass over old messages; every later start reads only true candidates.

### D3. Keyset pages for every sweep read

`pendingThreadRepliesPage`, `pendingSubmissionsPage` (all projects) and `routingCandidates` (orphans of one project) take `{ after?: PendingCursor; limit: number }`, order by `(project_id, seq)` and return the cursor of the last row; the sweeps loop pages of `SWEEP_PAGE = 100`. The unpaged `pendingThreadReplies()`, the all-projects `pendingSubmissions()` and `submittedMessages` stay until their callers move, then are removed. A page runs one message query (two for `routingCandidates`, one per branch), one references query (`in (...)` over at most 100 ids), and per project of the page one `routing.list` (at most two queries) and one marking statement; a page spans at most 100 projects, and in practice one. `pendingSubmissions(p)` for one project (used by the wake) filters `submitted_attempt < coalesce(handed_back_attempt, 1)` in SQL, so it returns only pending messages and its references query is bounded by the pending count.

- Why pages over one query: the `in (...)` lists must stay below SQLite's bound-variable limit whatever the backlog after a long outage.
- Indexes: a partial index on `(project_id, seq)` where `author = 'user' and routed_attempt is null` (thread replies, the upgrade pass and never-routed candidates), and one where `author = 'user' and handed_back_attempt is not null` (handed-back candidates and pending hand-backs). The wake's `pendingSubmissions(p)` adds a partial index where `author = 'user' and submitted_attempt = 0` for never-submitted top-level messages; with the three, every sweep and wake read scans only rows that can be pending, not the project's history. Task 4 checks them with `EXPLAIN QUERY PLAN`.

### D4. Batch handed-back read

`ChatStore.handedBackAmong(p, items: readonly { id; attempt }[]): Promise<ReadonlySet<string>>` returns, in one query, the ids whose `handed_back_attempt` equals the given attempt. `unroutedOf` computes each message's attempt from its record and makes one call. `isHandedBack` stays for the single-message callers (`fallback`, `hand-back`, `redirect`, `route-message`).

### D5. Orphans from candidates, not from every submission

`routeOrphans` (`runtime/reconcile.ts`) reads `routingCandidates(p)` page by page instead of `submittedMessages(p)`, which is removed from `ChatStore`. Each page is confirmed by `unroutedOf` (three queries), routed ones are marked, the rest are orphans. Query count per project: a bounded number per page, and the candidate set holds only messages that are unrouted or whose marker lags.

### D6. Open changes read in `@livespec/changes`

`ChangesService.listOpenChanges(projectId): Promise<readonly ChangeRow[]>` returns the same rows as `listChanges` restricted to changes not closed. The repository gains `openByProject(projectId)`, filtering `json_extract(state, '$.stage') <> 'closed'` in SQL; dependencies, waits, signals and last-step times are read for those changes only (`lastStepAt` and `stepsOfKind` gain the change-id filter by joining on the same predicate). The orchestrator adapter's `listOpen` calls it.

- Why `json_extract` over a new stage column: no migration in `changes`, the predicate is local to the repository, and the project's change count is small enough that the scan per project is cheap; the expensive part today is the per-closed-change hydration and status derivation, which disappears. A stage column stays an option if the board needs it later.
- `dependencyStates` still reads the dependency targets by id, including closed ones, so a dependency on a merged change keeps its status.

### D7. Typed store failure on `RoutingLog.get`

`get` answers `routing-not-found | store-failed`: the repository call runs in a `try`; an exception is logged at `error` level with the project and message ids and the error's `name` and `message` (store errors never hold chat text, so logs still carry no message text) and answered as `store-failed`. `RoutingErrorCode` gains `store-failed`. In `route-message.ts`, the code is checked against the typed union; every other caller (`fallback`, `forward`, `hand-back`, `redirect`) passes `store-failed` through as their result instead of treating it as "no record". `forward` today treats any failure as "no record" (attempt 1); it returns `store-failed` instead.

### D8. `./runtime` entry

`packages/orchestrator/src/runtime/index.ts` exports `openOrchestratorRuntime`, `OrchestratorRuntime`, `OrchestratorRuntimeDeps`, `isolatedAuthContext`, `modelUnavailable`, `unavailableModelSource` and the model source types; `package.json` adds `"./runtime": "./src/runtime/index.ts"`; `server/index.ts` drops those re-exports. Importers: `wire-orchestrator.ts`, `wire-orchestrator-providers.ts` and `tests/web/composition/wire-orchestrator.test.ts` (`modelUnavailable`). A repository guard test asserts that a fresh import of the root entry and of `./server` each loads no `@earendil-works/` module, by running each import in a child `bun` process and listing `require.cache`, and that `@livespec/orchestrator/runtime` is imported only under `apps/web/src/lib/server/composition/` and in tests.

`RoutingLog.list` can also throw on a store failure; typing it is out of scope (the callers treat a throw as an infrastructure failure of the whole run).

## Risks / Trade-offs

- [The marker and the routing record disagree after a crash] → the marker only ever lags; the sweep repairs it through the idempotent routing path (D1). A contract test covers a message with a record and no marker.
- [The first start after the upgrade is slow with a large backlog] → pages keep each query bounded; the cost is paid once (D2).
- [`json_extract` scan per project] → bounded by the project's change count, not by their history; revisit with a stage column if a project holds thousands of changes.
- [A `route_message` replay on a not-started change answers `already-routed` from `appendContextAndRoute` and the marker is not written there] → `markRoutedFromLog` covers it; if it is skipped, the next sweep heals it.
- [A routing write path forgets `markRouted`] → the message stays a candidate and is confirmed against the routing log at each sweep: correct, only slower; a contract test per write path asserts the mark.
- [`forward` now refuses on `store-failed` where it guessed attempt 1] → a store failure is not a business outcome; refusing is correct and the caller reports it (D7).
- [`shapings.listOpen` still reads every Shaping] → out of scope; tracked in #263 (`shapings-open-read`).

## Migration Plan

1. Migration `202701010000_orchestrator_routed_attempt` (module `orchestrator`): add `routed_attempt integer` to `orchestrator_chat_messages` and the partial indexes of D3. Its name sorts after every existing migration name (latest `202612310000_shapings_change_issues`), because the store applies migrations in one global name order and refuses an unordered one.
2. No data rewrite; the first start resolves old messages once (D2).
3. Rollback: the columns are additive and ignored by the previous code.

## Open Questions

None.
