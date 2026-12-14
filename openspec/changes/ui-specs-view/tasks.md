## 1. Batch history read in durable-docs

Blocked by: none

- [x] 1.1 Add `histories(p, itemIds)` contract cases to `packages/durable-docs/test/repository-contract.ts` (several items, foreign and unknown ids skipped, empty list, item id by code point then version order)
- [x] 1.2 Implement `DocsTx.histories` in `packages/durable-docs/src/ports.ts`, `store/docs-repository.ts` (one `where item_id in (…)` query, no query for an empty list) and `store/in-memory-repository.ts`
- [x] 1.3 Add "histories runs one statement" to `store/docs-repository.test.ts` with 20 ids
- [x] 1.4 Add `DurableDocs.histories` traced as `durable-docs.histories` in `services/durable-docs.ts` with a service test

## 2. Specs view model (pure domain)

Blocked by: none

- [x] 2.1 Add `apps/web/src/lib/features/specs/domain/` types for rows, sections, badges and history entries
- [x] 2.2 Implement `badgesFor` per design D4 (op or lock per item, product and constraints keys, whole-capability lock or remove/rename op reaching requirements, requirement adds rolling up, dedupe, code point order, id fallback) with tests in `tests/web/specs/badges.test.ts`
- [x] 2.3 Implement `buildSpecsView` (section order, row content, sort orders, "1 requirement"/"<n> requirements", product and constraints first line) with tests in `tests/web/specs/specs-view.test.ts`
- [x] 2.4 Implement `historyEntries` (newest first, ties by item id then version desc, requirement names, removed flag, change name fallback) with tests
- [x] 2.5 Implement `specsVersion` (string over living ids+versions, lock keys+holders, open op items+changes) and `filterTerms` (case-insensitive, trimmed, empty shows all) with tests

## 3. Specs server service, ports and remote functions

Blocked by: 1, 2

- [x] 3.1 Add `server/ports.ts` (`SpecsDocs`, `ChangeNames`) and `server/specs.service.ts` (`view`, `version`, `item(kind, projectId, docId)`) with tests over `createDurableDocs` + `InMemoryDocsRepository` and a names map fake, counting calls (four reads for `view`, fixed reads for `item`)
- [x] 3.2 Add `server/doc-item-source.ts`: one `DialogItemSource` per spec kind, ids `<projectId>~<docId>` (design D5), `null` for a doc of another kind, related groups per D6, version covering item, related items and badges, `watch` on the three doc events of the project; tests in `tests/web/specs/doc-item-source.test.ts`
- [x] 3.3 Add `server/project-guard.ts` (`specsProjectId(raw, projects)` → `ProjectId` or `null`, unit-tested for malformed and unknown ids) and `server/specs-versions.ts` (the `watchSpecs` generator over `liveValue` + `watchEvents` with a project filter), tested in `tests/web/specs/watch-specs.test.ts` (other project ignored, disconnect unsubscribes)
- [x] 3.4 Bind `SpecsServiceToken`, the `ChangeNames` adapter over `ChangesService.listChanges` and merge the spec dialog sources into `DialogItemSourcesToken` in `apps/web/src/lib/server/composition/wire.ts`/`tokens.ts`; extend `tests/web/composition/wire.test.ts`

## 4. Specs page and dialog kinds (UI)

Blocked by: 3

- [x] 4.1 Add `remote/specs.remote.ts` with `getSpecs` (`query`, shell `projectIdSchema`, 404 "Project not found" through the guard) and `watchSpecs` (`query.live`, app scope); it lands with its importer so `tests/repo/remote-files.test.ts` stays green
- [x] 4.2 Add `hooks/use-specs.svelte.ts` (reads `getSpecs`, watches `watchSpecs`, refreshes on version change) and `hooks/use-glossary-search.svelte.ts`
- [x] 4.3 Add page section components and replace the placeholder in `apps/web/src/routes/projects/[project]/specs/+page.svelte`; rows open dialogs through `getDialogStack().open`
- [x] 4.4 Add one main panel component per kind (content, badges, history) and register the six kinds in `apps/web/src/routes/dialog-kinds.ts`
- [x] 4.5 Run `bun run check`; fix violations without suppressions

## 5. Dev fixture seeding and technical checks

Blocked by: 3, 4

- [ ] 5.1 Add `seedSpecs` (design D10: four keyed seed changes, each step idempotent, optional `{ repo }`), plus Playwright-only `addCapabilities` and `writeSpecDelta` commands to `apps/web/src/lib/features/dev-fixture/remote/fixture.remote.ts`, with a server helper and unit test in `tests/web/dev-fixture/`
- [ ] 5.2 Add helpers to `tests/e2e/support/fixture.ts`
- [ ] 5.3 Add `tests/e2e/specs-request-count.e2e.ts`: 1 vs 20 capabilities and 1 vs 20 requirements in a dialog give equal remote requests and service reads; glossary typing makes no remote request; `getSpecs` with an unknown id fails with 404 "Project not found"
- [ ] 5.4 Add `tests/e2e/specs-live.e2e.ts`: a delta write shows a badge live, an applied glossary add appears live, an open requirement dialog shows "Content changed" and Reload shows the badge

## 6. User journeys

Blocked by: 4, 5

- [ ] 6.1 Add `seedSpecs` to `tests/journeys/support/seed.ts` and to the allowed seed names in `tests/repo/journeys-check.ts`
- [ ] 6.2 Widen `tests/repo/journeys.test.ts` to every living spec and the `specs/` of open changes (excluding `archive/`)
- [ ] 6.3 Add `tests/journeys/specs-view.journey.ts` with one journey per user scenario (10, listed in design D10 and the plan's matrix)
- [ ] 6.4 Record with `bun run test:journeys`, commit `.e2e/cache/` entries, and pass `bun run test:journeys:replay`
- [ ] 6.5 Run `bun run check` and `bun run test:e2e`
