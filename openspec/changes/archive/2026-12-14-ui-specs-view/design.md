## Context

The shell (`ui-shell-dialogs`) gives a Specs route with a placeholder (`apps/web/src/routes/projects/[project]/specs/+page.svelte`), a dialog kind registry (`routes/dialog-kinds.ts`, no product kinds yet) and a `DialogItemSources` map bound empty in `wire.ts`. `DurableDocs` (`packages/durable-docs/src/services/durable-docs.ts`) offers `living`, `locks`, `openDeltas` and single-item `history`, each one store transaction, and publishes `doc.delta-changed`, `doc.locks-changed` and `doc.version-created` after commit. Locks and deltas carry change ids only; `ChangesService.listChanges(projectId)` returns the project's changes with names in a fixed number of queries. Live helpers `liveValue`, `watchEvents` live in `src/lib/server/live/`. Journeys seed only through dev fixture commands allowed by `tests/repo/journeys-check.ts`.

## Goals / Non-Goals

**Goals:**
- One feature folder `src/lib/features/specs/` following `svelte-coding-standards` and `30-platform.md` §1b.
- A fixed number of requests and service calls for the page and for each dialog, whatever the number of items.
- Six dialog kinds registered through the existing seams, no shell change.

**Non-Goals:**
- Editing docs, showing delta content, a `change` dialog kind, pagination.

## Decisions

### D1. Feature layout
`features/specs/` holds `domain/` (pure view model: badges, rows, history merge), `server/` (`specs.service.ts`, `doc-item-source.ts`, ports), `remote/specs.remote.ts`, `schemas/`, `hooks/use-specs.svelte.ts`, `components/` (page sections and one main panel per kind). Pure functions in `domain/` carry the rules so they are unit-tested without SvelteKit.

### D2. Ports the feature owns
The specs service depends on two narrow ports, bound in the composition root:
- `SpecsDocs = Pick<DurableDocs, "living" | "locks" | "openDeltas" | "histories">` (single-item history goes through `histories` too), bound to `DurableDocsToken`; tests use `createDurableDocs` over the in-memory repository.
- `ChangeNames.names(projectId): Promise<ReadonlyMap<ChangeId, string>>`, bound to an adapter over `ChangesService.listChanges`; tests use a map fake. An unknown change id falls back to the id text.
Why: the feature never imports the changes package internals, and a later lighter name read replaces only the adapter.

### D3. `getSpecs` read
`getSpecs(projectId)` is a `query` calling `specsService.view(projectId)`: `living`, `locks`, `openDeltas` and `names` once each (four calls), then `buildSpecsView` in `domain/` produces sections and badges. It returns only what rows show: capability name, purpose, requirement count, badge names; product/constraints present flag and first line; glossary term and definition; decision number, title, status, successor number.

### D4. Badge rule
`changesOn(item)` = change ids of open delta operations on the item ∪ holders of a lock whose `key` is the item id, or `"product"` / `"constraints"` for those kinds. A capability-scope lock (`scope: "capability"`), a remove op of the capability or a change op whose name differs from the living name applies to the capability and all its requirements (so `detect` mode badges the same way). Pending adds of non-living items get no row; only requirement adds roll up to their capability. A capability row aggregates its own badges, its requirements' badges and requirement adds pending in a delta (`op: "add"`, `kind: "requirement"`, content `capabilityId`). Names are sorted by code point, de-duplicated.

### D5. Dialog ids carry the project
`DialogItemSource.load(id)` gets no project, but every docs read needs one. A spec dialog id is `<projectId>~<docId>` split at the first `~`; a project part containing `~` cannot be told apart, so such ids are refused (system ids are UUIDs). The source returns `null` (the shell's "Not found") for an id whose doc is not a living item of that project or whose doc kind differs from the dialog kind (`docKindOf`). Alternatives: a global doc lookup (adds a docs port method and a cross-project read) or reading the project from the page URL (forbidden by §1b).

### D6. Dialog kinds and data
Kinds `spec-capability`, `spec-requirement`, `spec-product`, `spec-constraints`, `spec-term`, `spec-decision`, registered in `routes/dialog-kinds.ts`. One `DialogItemSource` per kind, all built by `createDocItemSources(service, bus)`. `load` does the same four reads as `getSpecs` plus one `histories` call, so a dialog costs a fixed number of calls. Related groups: capability → `Requirements` (position order; row state = badge summary or `living`); requirement → `Capability`; decision → `Supersedes`, `Superseded by`; product, constraints, term → none. The body holds content, the item's badges and its history.

### D7. History
The capability dialog reads `histories(p, [capabilityId, ...requirementIds])`; other kinds read the single item through the same method. Entries are shown newest first (`createdAt` desc, then item id, then version desc), each with item title, version, change name and `removed` flag. Only living requirements enter a capability's history. The id list is bounded by the requirements of one capability; SQLite's bound-variable limit (32766) is far above any realistic count, and `histories` chunks nothing. Batch read added to `durable-docs` (spec delta): one SQL query `where item_id in (…)` for SQLite, a filter for in-memory, an empty id list returns `[]` without a query.

### D8. Live
- Page: `watchSpecs(projectId)` is a `query.live` resolving the bus from the app scope; `liveValue` re-reads `specsService.version(projectId)` on any of the three doc events of the project and yields a string hash of living ids+versions, lock keys+holders and open op items+changes. The page hook calls `getSpecs(id).refresh()` when it changes.
- Dialogs: each source's `watch(id, onChange)` subscribes to the three events for the item's project; the shell then reloads the version. The dialog version includes the item version, its related items' versions and its badge holders, so a change starting or stopping work on the item shows "Content changed".

### D9. Glossary search
Client-side filter of the loaded rows: case-insensitive substring over term and definition, whitespace trimmed; no request, no server schema. Empty result reads "No matching terms".

### D10. Seeding for journeys and checks
A dev fixture command `seedSpecs` (no argument) seeds the fixture project if needed, then runs four seed changes in order, each created through `ChangesService.create` with an idempotency `key` equal to its name (so a repeated call returns the existing change and its name resolves), and each step skipped when its effect is already there:
1. `seed-docs` (applied): adds capability `rate-limit` (purpose "Caps requests.", paths `src/limits/**`) with requirements `Per-IP cap` and `Burst`, product, constraints, glossary terms `Cap` and `Unit`, decision `Use SQLite` and decision `Use files` (numbers 1 and 2 on apply). Skipped when living docs are not empty.
2. `supersede-sqlite` (applied): changes decision 1 to `superseded` with `supersededBy` = the id of decision 2, which is only known once `seed-docs` is applied. Skipped when decision 1 is already superseded.
3. `tighten-limits` (applied): changes `Per-IP cap` text, giving version 2. Skipped when `Per-IP cap` is at version 2 or later.
4. `add-cache` (not applied, not started, so no session spawns; the docs service does not check the change stage): writes a change of `Per-IP cap` (lock + open op). Skipped when its delta already holds that op.
It returns the project id. Playwright checks need isolated state, so `seedSpecs` takes an optional `{ repo }` name (default `demo`) and creates or reuses the project `acme/<repo>`; `addCapabilities` and `writeSpecDelta` take a project id and create their change through the same keyed `create`. Scenarios with a user actor that only check data shape (Empty project, row content, decision status) are covered by unit tests, not journeys, because their WHEN does not start with the user. Journeys cover the scenarios whose actor is the user: Sections list the living docs, Search filters terms, No match, Capability opens its dialog, Requirement opens from its capability, Decision shows its successor, Glossary term opens its dialog, Constraints opens its dialog, Requirement history names its changes, Badge on the changed item. `seedSpecs` is added to the allowed seed names in `journeys-check.ts`. The four seed changes are created through `ChangesService.create` so their names resolve; the seed test asserts their names equal their bases exactly (`allocateName` would suffix a taken name). `tests/repo/journeys.test.ts` today reads only `openspec/specs/ui-shell-dialogs/spec.md`; it is widened to every living spec plus the `specs/` of open changes under `openspec/changes/` (not `archive/`), so this change's journeys validate before archive and keep validating after sync. Playwright-only commands (`addCapabilities`, `writeSpecDelta`) cover request counts and live checks.

### D11. Public contract
`DurableDocs.histories` and `DocsTx.histories` are a public package API addition (non-breaking). Shape in plan.md Contracts.

## Risks / Trade-offs

- [`listChanges` does more than names (status, dependencies)] → constant cost per call; swap the `ChangeNames` adapter for a lighter read later without touching the feature.
- [Dialog banner on badge changes may feel noisy] → accepted: who edits an item is part of what the dialog shows.
- [Four reads are four transactions, not one snapshot] → a concurrent write can show a badge for a lock without its op for one refresh; the next event re-reads.
- [Seed change creation depends on `ChangesService.create` input] → the fixture builds the input with the change validator's required fields; covered by a dev fixture unit test.

## Migration Plan

No data migration; the new batch read uses existing tables. Rollback is reverting the change.

## Open Questions

None.
