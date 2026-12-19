## Why

The orchestrator's restart sweep, pending reads and unrouted check load every user message of every project and filter in JavaScript, passing `in (...)` lists that grow with chat history toward SQLite's bound-variable limit; `get_status` for a project derives the status of every closed change on every call. Behaviour is correct today, but cost grows with a project's lifetime, and the bounded context of `orchestrator-context` (#261) builds on these reads. The package also leaks pi-durable into every import of `./server` and widens the routing log's error to `string`.

## What Changes

**Restart sweep and pending reads**
- From: `pendingThreadReplies` returns every thread reply ever posted and the service checks them against the routing log; `pendingSubmissions` filters attempts in JavaScript.
- To: the orchestrator keeps on its own message row the routing attempt it last recorded; pending reads and the orphan pass filter in SQL on its own columns, confirm only the candidates against the routing log, and read in fixed-size pages, so their store queries do not grow with routed history.
- Reason: cost must not grow with history. Impact: non-breaking; one migration of module `orchestrator`; messages stored before it are resolved once at the first start.

**Unrouted check**
- From: one handed-back query per routed message of a run.
- To: one batch read for the run's messages.

**Project status**
- From: `get_status` reads every change of the project with its derived status, then drops closed ones.
- To: `@livespec/changes` reads a project's open changes with one query per table whatever the number of closed changes; the orchestrator's changes port uses it.

**Routing log read**
- From: `RoutingLog.get` types only `routing-not-found`; a store failure throws, and `route-message.ts` widens the code to `string`.
- To: `get` answers `routing-not-found` or `store-failed`; callers handle both without widening.

**Package entries** (BREAKING for internal imports)
- From: `@livespec/orchestrator/server` re-exports the pi-durable runtime, the model source and the isolated auth context.
- To: they move to a new `./runtime` entry; importing `./server` does not load `@earendil-works/pi-durable`. Only the composition root imports `./runtime`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `orchestrator`: the package entries (`./runtime` added, the runtime leaves `./server`, imported only by the composition root, so `composition-root` needs no delta); query budgets for the restart sweep, the start-up orphan pass, pending reads, the unrouted check and project status; a forward refuses `store-failed` instead of guessing the attempt.
- `change-lifecycle`: a read of a project's open changes with a fixed number of queries whatever the number of closed changes.
- `inputs`: the routing record read answers `store-failed` for a store failure.

## Impact

- `packages/orchestrator`: `ports.ts` (`ChatStore`), `store/` (migration, chat repository), `testing/` (memory repository, contract suite), `server/thread.ts`, `server/project-status.ts`, `server/tools/route-message.ts`, `runtime/run-entries.ts`, `server/index.ts`, a new `runtime/index.ts` entry, `package.json` exports.
- `packages/changes`: a new open-changes read in `server/reads.ts`, `ChangesService` and `ChangeRepository`.
- `packages/inputs`: `RoutingLog.get` and `RoutingErrorCode`.
- `apps/web/src/lib/server/composition/`: `orchestrator-adapters.ts` (`listOpen`), `wire-orchestrator.ts` and `wire-orchestrator-providers.ts` import `./runtime`.
- `tests/repo/orchestrator-entries.test.ts`, `tests/web/composition/*`.
- No new dependency, no public HTTP or MCP contract change.
