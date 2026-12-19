## 1. Typed store failure on the routing log read

Blocked by: none

- [x] 1.1 `packages/inputs`: add `store-failed` to `RoutingErrorCode`; `RoutingLog.get` answers `routing-not-found | store-failed`, logging a store exception at `error` level with the project and message ids (`server/routing-log.ts`, test in `server/routing-log.test.ts`)
- [x] 1.2 `packages/orchestrator`: `forward`, `fallback`, `hand-back`, `redirect` and `route_message` pass `store-failed` through instead of treating it as "no record"; remove the `code: string` widening in `server/tools/route-message.ts`; replace the cast-based failing-log test with a typed one (scenario "Routing store fails while forwarding")
- [x] 1.3 `apps/web/src/lib/server/composition/orchestrator-adapters.ts` and `packages/orchestrator/src/server/ports.ts`: add `store-failed` to `appendContextAndRoute`'s error union so the adapter's `AppendRouteCode` compiles

## 2. Open change list read

Blocked by: none

- [x] 2.1 `packages/changes`: `ChangeRepository.openByProject(projectId)` and a variant of `lastStepAt` and `stepsOfKind` limited to open changes, in `store/change-repository.ts` and `fakes/repository.ts`, covered by the repository contract
- [x] 2.2 `ChangesService.listOpenChanges(projectId)` in `server/reads.ts` and `server/changes-service.ts`, traced like `listChanges`; tests for the four scenarios of "Open change list read", with the query counter
- [x] 2.3 `apps/web/src/lib/server/composition/orchestrator-adapters.ts`: `changesPortOf(...).listOpen` uses `listOpenChanges`; `tests/web/composition/orchestrator-adapters.test.ts` checks "Closed changes add no query" for `get_status`

## 3. `./runtime` entry of the orchestrator package

Blocked by: none

- [x] 3.1 Add `packages/orchestrator/src/runtime/index.ts` and the `./runtime` export in `package.json`; drop the runtime, model source and auth re-exports from `src/server/index.ts`
- [x] 3.2 Import them from `@livespec/orchestrator/runtime` in `wire-orchestrator.ts`, `wire-orchestrator-providers.ts` and `tests/web/composition/wire-orchestrator.test.ts`
- [x] 3.3 `tests/repo/orchestrator-entries.test.ts`: the four entries resolve; a child `bun` process importing the root entry, and one importing `./server`, loads no `@earendil-works/` module; `@livespec/orchestrator/runtime` is imported only under `apps/web/src/lib/server/composition/` and in tests

## 4. Routed attempt marker and bounded chat store reads

Blocked by: none

- [x] 4.1 Migration `202701010000_orchestrator_routed_attempt` (column `routed_attempt`, partial indexes) and `schema.ts`; migration test over the full composition module set
- [x] 4.2 `ChatStore` (`src/ports.ts`), additive: `markRouted(p, items)` (raises only), `handedBackAmong(p, items)`, `pendingThreadRepliesPage(page)`, `pendingSubmissionsPage(page)`, `routingCandidates(p, page)`; `pendingSubmissions(p)` for one project filters attempts in SQL
- [x] 4.3 SQLite (`store/chat-repository.ts`) and memory (`testing/memory-repository.ts`) implementations; repository contract cases in `testing/repository-contract.ts` for each read, the marker semantics (lagging marker stays a candidate, a redirect raises the attempt) and pages across projects

## 5. Bounded restart sweep, orphan pass and unrouted check

Blocked by: 1, 4

- [x] 5.1 Every routing write of the orchestrator (`server/thread.ts`, `server/fallback.ts`, `server/tools/route-message.ts`, `server/forward.ts` for the not-started append, `server/redirect.ts`) calls `markRouted` with `routingAttempt` of the stored record; replays answered `already-routed` use `markRoutedFromLog` (`server/routed-marker.ts`)
- [x] 5.2 `resumePending` (`server/thread.ts`) loops pages of thread replies and pending submissions; confirms each page with one `routing.list`, marks the routed ones and dispatches the rest
- [x] 5.3 `unroutedOf` (`runtime/run-entries.ts`) uses `handedBackAmong`; `routeOrphans` (`runtime/reconcile.ts`) loops `routingCandidates` pages and marks the routed ones; remove `submittedMessages`, the unpaged `pendingThreadReplies()` and the all-projects `pendingSubmissions()` from `ChatStore`, both stores and the contract
- [x] 5.4 Query-budget tests with 1 and 1 000 messages for the scenarios "Restart cost does not grow with routed replies", "Crash between the routing and the restart", "Pending read cost does not grow with submitted messages", "Unrouted check in fixed queries" and "Orphan pass cost does not grow with routed history"; existing thread, wake, reconcile and run-watch tests stay green

## 6. Whole-change gate

Blocked by: 2, 3, 5

- [x] 6.1 `bun run check` passes; `bun run test:journeys:replay` passes with no cache change (behaviour is unchanged for the user)
