## Why

Cache misses and rework dominate what the workbench costs (D27), yet nothing keeps per-step usage: `UsagePort` exists only as a port with an in-memory fake. Without stored records, prices and workflow metrics, the user cannot see what a change costs, where fix rounds spend money, or whether the mode, the decider and the cache rules work. `ui-usage` (#59) is blocked on this module.

## What Changes

- New package `@livespec/usage` (pure domain, SQLite store with migration module `usage`, services).
- A SQLite `UsagePort` adapter that passes the existing `describeUsageContract` suite.
- Prices: a catalog read from pi's model registry, user price overrides and model aliases stored by usage; a model without a price is `unpriced`, never zero.
- Cost and token aggregates over a time window, project or change, grouped by day, provider, model, tier, role, project, change or phase; totals equal the sum of their rows and count unpriced rows.
- Workflow facts projected in the same transaction from domain events, and workflow metrics computed from records plus facts: cost per change, per merged change, per phase, per unit and per fix round; first-attempt green rate; rounds per unit; stuck count; findings per review; cache hit rate and cache loss after an effort change; decider answers and fallbacks; tier mix vs a given target; time per phase; time waiting for the user.
- Usage settings (retention days, default 92) and a retention sweep at start and every 24 hours.
- Three new catalog events emitted by their owning changes and consumed here: `review.finished`, `unit.attempt-finished`, `decider.decided`.
- The composition root runs the `usage` migrations, attaches the usage projector and binds the usage services.

## Capabilities

### New Capabilities
- `usage-metrics`: usage record storage, prices with overrides and aliases, aggregates, workflow facts and metrics, usage settings and retention.

### Modified Capabilities
- `domain-contracts`: requirement *Domain event catalog* gains `review.finished`, `unit.attempt-finished` and `decider.decided` with their payloads (23 types).
- `composition-root`: requirement *Composition root* also runs the `usage` migrations, attaches the usage projector, binds the usage services and starts the retention sweep.

## Impact

- New: `packages/usage`; `tests/repo/usage-*.test.ts`.
- Modified: `packages/contracts/src/events/catalog.ts` and its test; `apps/web/src/lib/server/composition/` (`tokens.ts`, `wire.ts`, `compose.ts`), `apps/web/package.json`, `tests/web/composition/*`.
- Dependencies: `@earendil-works/pi-ai` 1.8.0 (already pinned in `@livespec/store`) added to `@livespec/usage`; no new third-party package.
- Producers (`session-pool` #42, `orchestrator` #44, `decider-system-one` #36, `units-and-evidence` #24, `fix-loop` #43, `review-findings` #25) emit the records and events later; this change tests against fakes.
