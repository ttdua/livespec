## Context

`changeGroups` (`apps/web/src/lib/features/board/domain/change-groups.ts`) keys a started change by `state.phase.kind` and builds a fixed group list from `PHASE_KINDS`. `ChangeRow` carries `state.pin.versionId` and `state.phase.phaseId`, but no flow. `createBoardService` (`board/server/board.service.ts`) reads `listChanges`, `changeIssues` and `listShapings` once each per board read; `tests/web/board/board-service.test.ts` pins those counts.

The flow of a pinned version is in the packs layer. `PacksService.list()` returns every installed pack with every version's `phases { id, kind, gate }` in one call (`packages/packs/src/server/list-packs.ts`). `PackFlows.flow(versionId)` in `@livespec/changes` reads one version per call.

## Goals / Non-Goals

**Goals:**
- Group started, open changes by phase id in flow order, per brainstorm.md.
- Keep the board at one call per service per board read.

**Non-Goals:**
- No change to `@livespec/changes`, `@livespec/packs` or any package API.
- No kind shown on the board.

## Decisions

**D1. Flows come from one `PacksService.list()` call per board read.** `createBoardService` gains `packs: Pick<PacksService, "list">` and calls `packs.list()` (no project id, so no holder reads) in the same `Promise.all` as the other reads. The composition root binds `PacksToken`.
- Alternative: `PackFlows.flow(versionId)` per distinct pinned version. Rejected: the read count grows with the pinned versions, which breaks the fixed-read rule.
- Alternative: a new `ChangesService` read returning rows with their flows. Rejected: it changes a package API for a display concern.
- Trade-off: `list()` reads every installed pack's versions inside the packs service. That cost depends on installed packs, not on board rows, and stays one service call.

**D2. Flow order is a pure domain function**, `phaseOrder(rows, versions)` in `board/domain/phase-order.ts`, returning the ordered phase ids:
1. Collect the pins of open started rows (`state.stage === "started"`), with distinct `versionId`.
2. Look up each pin's phase ids in `flows` by `versionId`. Sort the found (readable) versions by `number`, newest first. Comparing numbers is valid because the pack switch guard keeps every open pin on one pack.
3. Start from the newest readable version's ids. For each older readable version, newest first, walk its phases in flow order and insert each id not yet in the order right after its predecessor in that flow (already placed by then), or at the front if it has none.
4. Append the current phase ids of rows that are still not placed, sorted by id in code-unit order (versions missing from the list).

`changeGroups(rows, issues, order)` takes the order as a third argument. The domain stays free of server types: `flows` is `readonly PinnedFlow[]`, `{ id: string; number: number; phaseIds: readonly string[] }`, mapped from `PackList` in the board service.

**D3. Group key and label.** The key of a phase group is `phase:<id>`. The prefix keeps a phase id `closed` or `not-started` from colliding with the fixed groups (keys feed the Svelte `{#each}` key). The label is `phaseLabel(id)`: split on `-` and `_`, drop empty parts, capitalise the first letter of each part, join with a space. A fallback to the raw id covers an id made only of separators. Labels may collide (`review-1` and `review_1`, or an id `closed`); keys never do, and such packs are accepted as the pack author's choice. `PHASE_LABEL` and the `PHASE_KINDS` import are removed.

**D4. Fixture pack with two review phases.** A new in-memory pack `two-reviews` (`dev-fixture/server/fixture-pack.ts`, next to `fixture-pack`) has phases `define`, `build`, `review-1`, `review-2`, `ship` with kinds `specify`, `build`, `review`, `review`, `ship`. A new board scenario `two-reviews` installs it, sets the project's `workflowPack` to it through the existing `setWorkflowPack` port, and moves one change into each review phase. `BoardSeedPorts` gains `installPack(source)`.

## Risks / Trade-offs

- [The extra pack is visible in the settings pack list of the shared dev store] → Journeys select packs by name (`settings-pack.journey.ts` checks `fixture-pack` only). `tests/web/dev-fixture/settings-seed.test.ts` builds its own store, so its exact pack list is unaffected.
- [`resetFixture` does not uninstall packs (packs are insert-only)] → The scenario project `acme/board-two-reviews` is only used by its own journey. Its changes are cleared with the other board data.
- [Pack install or update emits no board event] → The order only depends on open changes' pins, which change only on Start or close, both board events. A newly installed version therefore cannot reorder the board before a change pins it.
- [`PacksService.list()` loads every installed version's manifest on each board read, including live refreshes] → Bounded by installed packs and versions, not rows. Accepted debt: if packs accumulate, add a packs read of just the pinned versions' phase ids.
- [The `ui-board` Purpose line says "the phase kinds"; delta operations cannot modify Purpose] → Reword it to "the phase ids of the pinned flow" in `openspec/specs/ui-board/spec.md` when the change is archived.
- [An old pinned version removed its predecessor id] → Handled in D2 step 3: an id with no predecessor goes to the front of the order. Accepted: rare, and the change is still shown.
