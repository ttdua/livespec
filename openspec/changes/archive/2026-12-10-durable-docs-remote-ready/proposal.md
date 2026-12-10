## Why

The Specs view and the Define gate (`ui-specs-view` #57, `ui-review-shaping-define` #53) show "being changed by <change>" badges and the draft delta, and must follow delta edits live. `DurableDocs.delta(changeId)` reads one change, so N open changes cost N calls, and delta writes, discards and lock changes publish nothing, so an open screen cannot follow them. The remote functions rules (`30-platform.md` §1b) require one call per list and events published after commit.

## What Changes

**Open deltas read**
- From: only `delta(changeId)` reads a delta.
- To: `openDeltas(projectId)` returns every change with an unapplied, undiscarded delta, grouped by change with the item ids it touches, from one store query on both repositories.
- Impact: non-breaking addition.

**Live signals**
- From: delta writes, discards and lock changes publish nothing; `applyOnMerge` only returns its `doc.version-created` events.
- To: the service publishes `doc.delta-changed` and `doc.locks-changed` after commit, and `applyOnMerge`'s `doc.version-created` events after commit (still returned).
- Impact: `DurableDocsDeps` gains `bus`; the composition root passes the existing event bus. The event catalog grows from 28 to 30 types.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `durable-docs`: new "Open deltas read" requirement; "Draft delta", "Repeated delta writes", "Lock lifetime", "Apply on merge" and "Durable docs storage" gain the publish obligations and the repository read.
- `domain-contracts`: "Domain event catalog" lists `doc.delta-changed` and `doc.locks-changed` (28 to 30 types) with their payloads.

## Impact

- `packages/durable-docs`: `ports.ts` (`DocsTx.openOps`), both repositories and the repository contract test, `services/durable-docs.ts`, the test harness.
- `packages/contracts`: event catalog and its test.
- `apps/web/src/lib/server/composition/wire.ts`: pass the event bus.
- No new dependency, no schema migration (the read uses the existing `docs_delta_ops` table).
