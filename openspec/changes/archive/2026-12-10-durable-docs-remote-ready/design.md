## Context

`createDurableDocs` wraps a `DocsRepository` and returns results as values; `applyOnMerge` already builds `doc.version-created` events but leaves publishing to the caller. `@livespec/contracts/app` provides `publishAfterCommit(bus, events, logger)`, used by `projects` and `repo-git`. `docs_delta_ops` holds one row per (change, item) with `project_id`, so a project's open deltas are one query. See brainstorm.md for the agreed approach.

## Goals / Non-Goals

**Goals:**
- One-call, one-query `openDeltas(projectId)` equal per group to `delta(c)`.
- Events published by the service after the transaction resolves, never for a refused operation.

**Non-Goals:**
- Screens and remote functions; paging; outbox-based events; changing existing method signatures or `ApplyResult`.

## Decisions

- **`DocsTx.openOps(p)` returns every op of the project; the service groups.** One query over `docs_delta_ops` ordered by change id then `seq`; the in-memory repository sorts the same way (by code point). Why: the grouping is pure and shared; the port stays a plain read. Alternative: grouping in SQL, rejected as repository-specific logic that would have to be duplicated.
- **Result type `OpenDelta = { changeId, ops, itemIds }`**, exported from the package root; `itemIds` follow `ops` order. Public contract; shape in plan.md.
- **Events from the service via `publishAfterCommit`, not the store outbox.** `DocsTx` has no unit-of-work event hook and the in-memory repository no outbox; the service knows the outcome once the transaction resolves. Cost: an event is lost if the process dies between commit and publish; screens re-read on reconnect.
- **What a write reports.** `writeDelta` returns, besides the outcome, the item ids it put or dropped (`cascade` already computes both) and whether it took a new lock. `doc.delta-changed` is published only for an accepted write; `doc.locks-changed { changeId }` only when a new lock row was added.
- **Discard and apply read before clearing.** In one transaction, `discard` reads the change's ops and locks, then clears; it publishes `doc.delta-changed` (item ids of the discarded ops, possibly none) and `doc.locks-changed` when locks existed. `applyOnMerge` publishes its `doc.version-created` events and `doc.locks-changed` when it released locks, and no `doc.delta-changed`.
- **Consumer contract for detect mode.** A merge in `detect` mode takes no locks and publishes only `doc.version-created` (no `changeId`); subscribers that show open deltas MUST refetch `openDeltas` on every `doc.version-created`.
- **Event ids and time** come from the injected `IdGenerator` and `Clock`, so tests are deterministic.
- **Catalog.** `doc.delta-changed` payload `{ changeId, itemIds }` and `doc.locks-changed` payload `{ changeId }` are added to `EventPayloads` and the type-key table.

## Risks / Trade-offs

- [Lost event on crash after commit] → Same trade-off as every publisher; live queries re-read on reconnect.
- [Many ops in one project in one read] → Bounded by open changes; callers get everything in one query by design.
- [`discard` and `apply` do extra reads, and `openOps(p)` filters `project_id` without an index] → `docs_delta_ops` holds only open deltas and stays small; add an index on `project_id` in a later migration if it grows (none now).
- [`DurableDocsDeps` gains a required `bus`] → Only the composition root and the test harness construct it.
