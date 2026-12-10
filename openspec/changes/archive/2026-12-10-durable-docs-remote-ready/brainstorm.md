## Design Summary

**Intent.** `ui-specs-view` (#57) and `ui-review-shaping-define` (#53) show "being changed by <change>" badges and the Define gate's delta, and must follow delta edits live. Today `DurableDocs.delta(changeId)` reads one change, so a screen with N open changes costs N calls, and delta writes, discards and lock changes publish nothing (`applyOnMerge` hands its `doc.version-created` events back to the caller). Under the remote functions rules (`30-platform.md` §1b, "Reads" and "Services") a list read is one call and every change a screen shows is published after commit. This change closes both gaps. Issue ttdua/livespec#98 settles scope, decisions and acceptance criteria; it lists no open question, so the design is confirmed and nothing was reopened.

**Goals**
- `DurableDocs.openDeltas(projectId)` returns, in one call and one store query over `docs_delta_ops`, every change of the project with an unapplied, undiscarded delta: its operations (equal to `delta(c)`) and the ids of the items it touches, grouped by change. A change whose delta was applied or discarded is absent. Both repositories (SQLite and in-memory) support it and pass the same contract test.
- New domain events, published by the service after commit: `doc.delta-changed { changeId, itemIds }` on every accepted delta write and every discard, and `doc.locks-changed` when the project's spec locks change. Both are added to the closed event catalog in `@livespec/contracts`.
- `applyOnMerge`'s `doc.version-created` events are published by the service after commit (they are still returned in the result).
- Span `durable-docs.openDeltas`.

**Non-goals**: the Specs view and Define gate (`ui-specs-view`, `ui-review-shaping-define`); the remote functions themselves (owned by the `ui-*` changes); paging.

**Anti-goals**: changing the behaviour or signature of any existing method (the `ApplyResult` shape stays); one store query per change inside `openDeltas`; an event for a refused write, a refused apply or a lock set that did not change; publishing before commit.

**Living requirements touched**
- `durable-docs`: "Apply on merge" gains the publish obligation; "Draft delta", "Repeated delta writes", "Lock lifetime" and "Apply on merge" gain the delta and lock events; "Durable docs storage" gains the repository read; a new requirement defines `openDeltas`.
- `domain-contracts`: "Domain event catalog" grows from 28 to 30 types, with the two new payloads.

## Alternatives Considered

### Alternative A: Loop over `delta(c)` inside `openDeltas`
- **Approach**: list the project's open changes, then call `ops(c)` per change.
- **Pros**: no new repository method.
- **Cons**: one query per change, the exact problem §1b forbids; fails the "one call" acceptance criterion.
- **Why not chosen**: violates the "one query per table" rule.

### Alternative B: Events through the store outbox
- **Approach**: record events inside the repository transaction and let the store publish them.
- **Pros**: events cannot exist without their committed change.
- **Cons**: `DocsTx` has no unit-of-work event hook and the in-memory repository has no outbox; adds a port change for no gain, because the service already knows the outcome after the transaction resolves.
- **Why not chosen**: the issue asks for "published after commit by the service"; `publishAfterCommit` does that with no port change.

### Alternative C: One repository read for all open ops, grouped in the service; events from the service after commit (chosen)
- **Approach**: add `DocsTx.openOps(projectId)` (every op of the project, ordered by change then `seq`), group by change in the service, and publish through the `EventBus` with `publishAfterCommit` once the transaction has resolved.
- **Pros**: fixed query count; small port growth; the same pattern as `projects` and `repo-git`.
- **Cons**: a crash between commit and publish loses an event (same as every other publisher; the screens re-read on reconnect).
- **Why not chosen**: n/a (chosen).

## Agreed Approach

Alternative C, as settled in the issue. It reuses `publishAfterCommit` and the contracts `InMemoryEventBus`, and adds no dependency.

## Key Decisions

- (issue) Event names, `doc.delta-changed { changeId, itemIds }`, and publishing after commit by the service.
- (my call) A group is `{ changeId, ops, itemIds }`: `ops` equals `delta(changeId)` (in `seq` order) and `itemIds` lists the ops' item ids in the same order; groups are ordered by change id by code point, so results are deterministic on both repositories.
- (my call) `doc.delta-changed.itemIds` for a write lists every item whose operation the write put or dropped (a capability removal also drops the change's own requirement operations); for a discard it lists the discarded operations' items. A discard of an empty delta still publishes one event, with no item ids, because the acceptance criterion says every discard.
- (my call) `doc.locks-changed` carries `{ changeId }`, the change whose held locks changed, and is published only when that change's lock set actually changed: a write that took a new lock, a discard or an apply that released at least one. A write that took no new lock publishes none.
- (my call) An apply publishes `doc.version-created` for each version and `doc.locks-changed` when it released locks, but no `doc.delta-changed`: the version events already tell a view that the items moved on, and the delta leaves the open set.
- (my call) `DurableDocsDeps` gains `bus: EventBus`; the composition root passes the existing `EventBusToken` service. Handler failures are logged, never thrown, by `publishAfterCommit`.

## Open Questions

None.
