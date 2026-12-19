## Why

Every board read, including each live refresh, pays two costs that grow with accumulated history instead of with the rows shown: the packs read loads every installed pack version's manifest, and `changeIssues` parses the brief of every approved Shaping of the project. Both were accepted as debt (`board-group-by-phase-id` D1, `ui-board` Risks; issues #206 and #200). Paying them now keeps live refresh cheap as packs and Shapings accumulate.

## What Changes

**Pack flows for the board**
- From: `getBoard` calls `PacksService.list()`, which reads every pack and every version manifest.
- To: `getBoard` calls a new packs read `flows(versionIds)` once, with the distinct pinned version ids of the project's open started changes, after the change list is read. It returns those versions' phase ids in flow order with one query.
- Reason: the board only needs the pinned versions' flows.
- Impact: non-breaking; `list()` stays for the settings pack list.

**Change issues read**
- From: `changeIssues(projectId)` parses every approved brief per read.
- To: approving a Shaping records its change issues in the same transaction; `changeIssues` reads those records with one indexed query. A migration in the `shapings` set creates the records table and backfills it from existing approved Shapings.
- Reason: read cost independent of the number of approved Shapings.
- Impact: non-breaking; same returned map. New table and migration.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `ui-board`: "Board read" scopes the packs read to the pinned versions.
- `workflow-packs`: adds a pinned flows read; "Traced pack commands" gains its span.
- `shaping`: "Change issues read" is served from records written at approval, with a backfill; "Shapings persistence" stores those records.

## Impact

- `packages/packs`: `PacksService.flows`, a `PackRepository` read of version flows by ids (SQLite and in-memory), contract tests.
- `packages/shapings`: change issue table, migration with backfill, repository read/write, approval write, `changeIssues` rewrite; `approvedBriefs` is removed once unused.
- `apps/web` board service and its composition; `tests/web/board/board-service.test.ts`.
- No new dependency, no public API or CLI change outside the packages.
