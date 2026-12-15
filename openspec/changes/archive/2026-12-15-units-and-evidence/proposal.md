## Why

A change cannot be planned or built yet: there are no units, `nextPhase` has no plan checks and no "every unit done" exit condition, and nothing proves that code was written red → green. The Plan gate UI (#54), the change tools (#40), review findings (#25) and the fix loop (#43) are blocked on a unit model with evidence. This change adds units, the plan lock and receipts, so every unit is proven at a commit on the change branch before the change moves on.

## What Changes

- New package `@livespec/units`: the unit plan of a change (covers, scenarios, files, depends, one `Verify`, difficulty, tags, build mode with its proposer), written while the change is in a `plan` phase and locked with per-unit digests when the change leaves it.
- Plan checks of the core catalog owned by this change, provided to `nextPhase` as a `PhaseExitCheck`: `units-format`, `coverage`, `unit-classification`, `verify-red-on-base`, `size-limits`; plus the core exit condition that every unit is done in the phases after the plan.
- Amendments after the lock (edit, add, drop) through an `amendment` request; an approval updates the unit and its locked digest.
- Start and finish receipts: start runs `Verify` in the unit worktree and must be red; finish refuses a dirty worktree or a commit without the trailer `Livespec-Unit: <change>/<unit>`, runs `Verify`, records a green or red receipt and emits `unit.attempt-finished`; a green receipt merges the unit into the change branch, runs `Verify` there and removes the unit worktree.
- Derived unit status (`blocked`, `ready`, `running`, `stuck`, `done`, `reopened`); a unit is done only with a green receipt at a merged commit on the change branch, its latest review round clean and no open finding; a fix-loop budget of 5 rounds per unit (pack `loops.fix_rounds`), then a Stuck request.
- `listUnits(changeId)` for the UI: every unit with status, receipts, base-check results and coverage in one call; a `unit` item source for the reference index.

**Domain event catalog**
- From: 45 event types; no event for a change in a change's units.
- To: 46 types, adding `units.changed` with `changeId` and `version`.
- Reason: plan writes, locks, amendments, receipts and status changes must reach live UI queries and the reference index (30-platform.md §1b).
- Impact: non-breaking addition; exhaustive switches over `DomainEvent["type"]` must handle it.

**Composition root**
- From: the changes service has no phase exit checks; no units service.
- To: the units service on the app store with its migrations, adapters over the changes repository, packs, durable docs, repo workspace, Verify runner, decider list and requests service; its exit check bound into the changes service; its event subscriptions attached; the `unit` item source in the references projector.
- Reason: makes the plan checks, the lock and the receipts reachable from the running app.
- Impact: non-breaking; adapters passed to the wiring still override the defaults.

## Capabilities

### New Capabilities
- `units-and-evidence`: units and the plan, the plan checks, the lock and amendments, start and finish receipts with the trailer and clean-worktree rules, the unit merge, derived unit status, the fix-loop budget and Stuck, the list read, events, storage and tracing.

### Modified Capabilities
- `domain-contracts`: the domain event catalog gains `units.changed`.
- `composition-root`: the composition root builds the units service, migrates its tables and binds its exit check, subscriptions and item source.

## Impact

- New: `packages/units` (domain, server, store, fakes, testing entries), repository tests `tests/repo/units-entries.test.ts` and `tests/repo/units-guard.test.ts`.
- `packages/contracts/src/events/catalog.ts` (one event type) and the exhaustive switches over event types.
- `apps/web/src/lib/server/composition/` (`compose.ts`, `wire.ts`, `tokens.ts`, a new `wire-units.ts` and `units-adapters.ts`).
- Dependencies: workspace packages only (`@livespec/contracts`, `@livespec/references`, `@livespec/store`, `kysely`, `valibot`); no new third-party dependency.
- Out of scope: the MCP tools that call the service (#40), finding dispositions and review rounds (#25, read through a port), session reuse, tier and effort per round (#43), the Plan gate screens (#54), refactor units that are green on base, parallel lanes.
