# ui-specs-view Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`ui-specs-view`, `durable-docs`) and `design.md`.

**Goal:** Replace the Specs placeholder with the live Specs view of the durable docs, six item dialogs with history and "Being changed by" badges, at a fixed request cost.

**Architecture:** A `features/specs/` feature: pure view-model functions in `domain/`, a service over two narrow ports (`SpecsDocs`, `ChangeNames`) in `server/`, dialog item sources that plug into the existing shell registry, and two remote functions (`getSpecs` query, `watchSpecs` live). `durable-docs` gains one batch history read. Journeys seed through a new dev fixture command.

**Tech Stack:** SvelteKit 3 remote functions, Svelte 5 runes, Valibot, Kysely/SQLite, Bun test, Playwright, e2e Army.

Skills for every task: `coding-standards`, `svelte-coding-standards` (UI and remote), `ddd-standards` (badge rules), `test-driven-development`; Task 6 also `e2e-army-testing`.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `DocsTx.histories` | new | `histories(p: ProjectId, itemIds: readonly DocId[]): Promise<readonly ItemVersion[]>` — item id by code point, then version asc; foreign/unknown ids skipped; `[]` without a query for an empty list | yes (`@livespec/durable-docs`) |
| `DurableDocs.histories` | new | `histories(p: ProjectId, itemIds: readonly DocId[]): Promise<readonly ItemVersion[]>`, span `durable-docs.histories` | yes |
| `SpecsDocs` | new | `Pick<DurableDocs, "living" \| "locks" \| "openDeltas" \| "histories">` in `features/specs/server/ports.ts` (single-item history also via `histories`, design D2) | no |
| `ChangeNames` | new | `{ names(p: ProjectId): Promise<ReadonlyMap<ChangeId, string>> }` | no |
| `SpecKind` | new | `"spec-capability" \| "spec-requirement" \| "spec-product" \| "spec-constraints" \| "spec-term" \| "spec-decision"`; `docKindOf: Record<SpecKind, DocKind>` | no |
| `SpecDialogId` | new | string `<projectId>~<docId>`; `parseSpecDialogId(id): { projectId: ProjectId; docId: DocId } \| null` splits at the first `~`, both parts through `parseId`; `formatSpecDialogId` | no |
| `Badge` | new | `Readonly<{ changeId: string; name: string }>` | no |
| `SpecsView` | new | `Readonly<{ projectId: string; version: string; capabilities: CapabilityRow[]; product: TextRow \| null; constraints: TextRow \| null; glossary: TermRow[]; decisions: DecisionRow[] }>`; `CapabilityRow = { id, name, purpose, requirementCount, countLabel, badges: Badge[] }`; `TextRow = { id, firstLine, badges }`; `TermRow = { id, term, definition, badges }`; `DecisionRow = { id, number, title, status: "accepted" \| "superseded", successorNumber: number \| null, badges }` (ids are `SpecDialogId`; `version` = `specsVersion` of the reads the view was built from, so the page can refresh when the live version differs — internal contract) | no |
| `HistoryEntry` | new | `Readonly<{ itemId: string; itemTitle: string; version: number; changeName: string; removed: boolean; createdAt: string }>` | no |
| `SpecItemBody` | new | discriminated by `kind: DocKind`: content per kind (capability `purpose, paths`; requirement `text, scenarios`; product/constraints `text`; term `definition`; decision `number, title, body, status`), plus `badges: Badge[]`, `history: HistoryEntry[]`; it is `ItemView<SpecItemBody>.body` | no |
| `badgesFor` | new | `(input: { living: readonly DocItem[]; locks: readonly SpecLock[]; open: readonly OpenDelta[]; names: ReadonlyMap<ChangeId, string> }) => ReadonlyMap<DocId \| "product" \| "constraints", readonly Badge[]>` (product/constraints keyed by their item ids in the result) | no |
| `buildSpecsView` | new | `(projectId: ProjectId, living, badges, version: string) => SpecsView` | no |
| `historyEntries` | new | `(versions: readonly ItemVersion[], titles: ReadonlyMap<DocId, string>, names) => HistoryEntry[]` | no |
| `specsVersion` | new | `(living, locks, open) => string` (stable, order-independent) | no |
| `filterTerms` | new | `(rows: readonly TermRow[], text: string) => TermRow[]` | no |
| `SpecsService` | new | `{ view(p): Promise<SpecsView>; version(p): Promise<string>; item(kind: SpecKind, p, docId): Promise<ItemView<SpecItemBody> \| null> }` — `null` when the doc is missing, of another project, or its `DocKind` differs from `docKindOf[kind]` | no |
| `specsProjectId` | new | `(raw: string, projects: Pick<ProjectService, "get">) => Promise<ProjectId \| null>` in `server/project-guard.ts` | no |
| `SpecsServiceToken` | new | `token<SpecsService>("SpecsService")` in `tokens.ts` | no |
| `createSpecDialogSources` | new | `(service: SpecsService, bus: EventBus) => DialogItemSources` (six entries) | no |
| `getSpecs` | new | `query(projectIdSchema, (raw) => SpecsView)`, 404 "Project not found" for invalid or unknown id | no |
| `watchSpecs` | new | `query.live(projectIdSchema, (raw) => AsyncGenerator<string>)` | no |
| `seedSpecs` | new | dev `command(v.optional(v.object({ repo: kebab name })))` → project id `string`; project `acme/<repo>` (default `demo`); each step idempotent (design D10) | no |
| `addCapabilities` | new | dev `command({ projectId: string, count: 1..50, requirements: 0..50 })` → capability ids `string[]` (Playwright only; change keyed `bulk-<count>-<requirements>`) | no |
| `writeSpecDelta` | new | dev `command({ projectId: string, change: kebab name, op: "change-requirement" \| "add-term", target: string, apply: boolean })` → void; the change is created through keyed `ChangesService.create` (key = name) so its name resolves (Playwright only) | no |
| `wire` deps | modified | `DialogItemSourcesToken` value = dev/ui sources merged with `createSpecDialogSources(...)` | no |

---

## Task 1: Batch history read in durable-docs — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Normal
**Blocked by:** none

Files: modify `packages/durable-docs/test/repository-contract.ts`, `packages/durable-docs/src/ports.ts`, `packages/durable-docs/src/store/docs-repository.ts`, `packages/durable-docs/src/store/in-memory-repository.ts`, `packages/durable-docs/src/store/docs-repository.test.ts`, `packages/durable-docs/src/services/durable-docs.ts`; create `packages/durable-docs/src/services/histories.test.ts`.

- [ ] **Step 1:** Add contract tests: three items' versions equal their `history` entries in item id then version order; another project's id and an unknown id are skipped; `[]` for no id. Run `bun test packages/durable-docs` → fails (no method).
- [ ] **Step 2:** Add `histories` to `DocsTx` (see Contracts); implement in-memory (filter project + ids, sort with `compareCodePoints`, then version) and SQLite (`versionRows(trx, p).where("docs_versions.item_id", "in", ids).orderBy(item_id).orderBy(version)`, early `[]`). Contract tests pass.
- [ ] **Step 3:** Add "histories runs one statement" to `docs-repository.test.ts` with 20 ids, following the "openOps runs one statement" test; pass.
- [ ] **Step 4:** Failing service test: `createDurableDocs(...).histories` returns the same as the tx and opens span `durable-docs.histories`; implement as `read("histories", (tx) => tx.histories(p, ids))`; pass.
- [ ] **Step 5:** `bun test packages/durable-docs && bun run typecheck`; commit `feat(durable-docs): add a batch history read`.

---

## Task 2: Specs view model — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5
**Difficulty:** Hard
**Blocked by:** none

Files: create `apps/web/src/lib/features/specs/domain/{types.ts,spec-dialog-id.ts,badges.ts,specs-view.ts,history.ts,version.ts,glossary-filter.ts}`, `apps/web/src/lib/features/specs/domain.ts` (barrel), `tests/web/specs/{spec-dialog-id,badges,specs-view,history,version,glossary-filter}.test.ts`. Use `@livespec/durable-docs/testing` builders for inputs.

- [ ] **Step 1:** `types.ts` with `SpecKind`, `docKindOf`, `Badge`, rows, `SpecsView`, `HistoryEntry`, `SpecItemBody` per Contracts; `spec-dialog-id.ts` with tests (valid split, missing `~`, empty part, invalid id part → `null`; format then parse round-trips; a project id containing `~` makes `formatSpecDialogId` throw since it cannot round-trip).
- [ ] **Step 2:** Failing `badges.test.ts`, one test per rule: op on item; lock with item key; product lock key `"product"` badges the product item; capability-scope lock badges capability and each requirement; a capability remove op and a change op with a new name do the same; requirement op rolls up to capability; requirement add (not living) rolls up via `content.capabilityId`; same change via op and lock listed once; two changes in code point order of names; unknown change id falls back to the id. Implement `badgesFor`; pass.
- [ ] **Step 3:** Failing `specs-view.test.ts`: section contents, capability order by name (code point), "1 requirement"/"2 requirements", product/constraints first line, terms by term, decisions by number with `successorNumber` from `supersededBy`, empty project → empty lists/nulls, badges attached. Implement `buildSpecsView`; pass.
- [ ] **Step 4:** Failing `history.test.ts`: newest `createdAt` first, ties item id then version desc, requirement entries carry their name, removed flag, unknown change → id. Implement `historyEntries`; pass.
- [ ] **Step 5:** Failing `version.test.ts` (same input in different order → same string; new lock, new op, new version each change it) and `glossary-filter.test.ts` (`unit` → `Unit` only; ` UNIT ` same; `zzz` → none; empty/whitespace → all). Implement; pass.
- [ ] **Step 6:** `bun test tests/web/specs && bun run lint`; commit `feat(web-ui): add the specs view model`.

---

## Task 3: Specs service, dialog sources and remote functions — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2

Files: create `apps/web/src/lib/features/specs/server/{ports.ts,specs.service.ts,spec-item.ts,specs-versions.ts,project-guard.ts,doc-item-source.ts,change-names.ts}`, `apps/web/src/lib/features/specs/index.ts`, `tests/web/specs/{specs.service,spec-item,doc-item-source,watch-specs,project-guard,change-names}.test.ts`; modify `apps/web/src/lib/server/composition/tokens.ts`, `apps/web/src/lib/server/composition/wire.ts`, `tests/web/composition/wire.test.ts`.

- [ ] **Step 1:** `ports.ts` (`SpecsDocs`, `ChangeNames`). Failing `specs.service.test.ts` with `createDurableDocs` over `InMemoryDocsRepository` wrapped in a call-counting proxy and a map `ChangeNames`: `view` makes exactly one `living`, `locks`, `openDeltas` and `names` call for 1 and for 20 capabilities; `item("capability", …)` returns purpose, paths, `Requirements` rows in position order, badges, and history over capability + living requirements from exactly one `histories` call for 1 and 20 requirements; `item` of a missing or other-project doc, or `item("spec-term", p, <capabilityId>)` (kind mismatch) → `null`; decision → `Supersedes`/`Superseded by`; after a discard, `view` has no badge for the change; `view` makes no `histories` call. Keep `view`/`version` in `specs.service.ts` and the item assembly (content, related groups, history merge) in `spec-item.ts`. Implement; pass.
- [ ] **Step 2:** `change-names.ts`: adapter `changeNamesFrom(changes: Pick<ChangesService, "listChanges">)` → map id→name; test with a stub.
- [ ] **Step 3:** Failing `doc-item-source.test.ts`: `createSpecDialogSources` has six kinds; `load("<p>~<doc>")` maps to `service.item`; title per kind (capability name, requirement name, `Product`, `Constraints`, term, `<n>. <title>`); malformed id → `null`; version changes when the item, a related item or its badges change; `watch` fires on the three doc events of its project only and the returned function unsubscribes (use `InMemoryEventBus` fake from `@livespec/contracts` fakes). Implement; pass.
- [ ] **Step 4:** Failing `project-guard.test.ts`: `specsProjectId` returns `null` for a malformed id and an unknown project, the id otherwise; implement. Failing tests then `server/specs-versions.ts`: `specsVersions(service, bus, p, abort)` = `liveValue(() => service.version(p), watchEvents(bus, ["doc.delta-changed","doc.locks-changed","doc.version-created"], e => e.projectId === p), abort)`, tested in `watch-specs.test.ts` (first value, re-yield on own project event, other project's event causes no `version` call, abort removes subscriptions).
- [ ] **Step 5:** Bind in `wire.ts`: `SpecsServiceToken` singleton over `DurableDocsToken` and `changeNamesFrom(r.resolve(ChangesToken))`; `DialogItemSourcesToken` becomes a singleton merging `a.dialogItemSources` with `createSpecDialogSources(service, bus)`. Extend `wire.test.ts`: the six spec kinds resolve. Run `bun test tests/web tests/repo`.
- [ ] **Step 6:** `bun run typecheck && bun run lint`; commit `feat(web-ui): serve the specs view and spec dialogs`.

---

## Task 4: Specs page and dialog kinds — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4, 4.5
**Difficulty:** Hard
**Blocked by:** Task 3

Files: create `apps/web/src/lib/features/specs/remote/specs.remote.ts`, `apps/web/src/lib/features/specs/hooks/{use-specs.svelte.ts,use-glossary-search.svelte.ts}`, `apps/web/src/lib/features/specs/components/{SpecsPage.svelte,CapabilitiesSection.svelte,TextDocsSection.svelte,GlossarySection.svelte,DecisionsSection.svelte,BadgeList.svelte,HistoryList.svelte,CapabilityMain.svelte,RequirementMain.svelte,TextDocMain.svelte,TermMain.svelte,DecisionMain.svelte}`, `apps/web/src/lib/features/specs/kinds.ts`; modify `apps/web/src/routes/projects/[project]/specs/+page.svelte`, `apps/web/src/routes/dialog-kinds.ts`, `apps/web/src/lib/features/specs/index.ts`.

- [ ] **Step 1:** `specs.remote.ts` (thin adapter): `getSpecs` resolves `SpecsServiceToken` and `ProjectsToken` from `locals.scope`, calls `specsProjectId` (`error(404, "Project not found")` on `null`), returns `service.view(id)`; `watchSpecs` reads `getRequestEvent().request.signal` before the first await, resolves the service and bus from `appScope()`, guards the id the same way, returns `specsVersions(...)`. `use-specs.svelte.ts`: `$derived(getSpecs(id()))`, `$derived(watchSpecs(id()))`; an `$effect` calls `getSpecs(id()).refresh()` when the live version differs from the first seen. `use-glossary-search.svelte.ts` wraps `filterTerms` over a `$state` text.
- [ ] **Step 2:** Section components: headings `Capabilities`, `Product`, `Constraints`, `Glossary`, `Decisions`; "None" when empty; each row is a `<button>` that calls `getDialogStack().open({ kind, id })`; `BadgeList` renders "Being changed by <name>"; glossary has a labelled search input (`aria-label="Search glossary"`) and "No matching terms". Replace the placeholder page with `<SpecsPage id={page.params.project} />`.
- [ ] **Step 3:** Main panels per kind (props `MainPanelProps`; body typed through a narrow guard on `kind`, no type assertion), each with `BadgeList` and `HistoryList` (version, change name, "removed", requirement name). `kinds.ts` exports the six `DialogKind`s with groups (capability `requirements: Requirements`; requirement `capability: Capability`; decision `supersedes: Supersedes`, `supersededBy: Superseded by`; others `[]`); register them in `routes/dialog-kinds.ts` next to dev kinds.
- [ ] **Step 4:** `bun test tests/repo/remote-files.test.ts` passes (page → `use-specs` → `specs.remote.ts`); `bun run check` passes with no suppressions. Browser verification is left to Tasks 5 and 6.
- [ ] **Step 5:** Commit `feat(web-ui): show the specs view and spec item dialogs`.

---

## Task 5: Dev fixture seeding and technical checks — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4
**Difficulty:** Hard
**Blocked by:** Task 3, Task 4 (the e2e checks drive the page)

Files: create `apps/web/src/lib/features/dev-fixture/server/specs-seed.ts`, `tests/web/dev-fixture/specs-seed.test.ts`, `tests/e2e/specs-request-count.e2e.ts`, `tests/e2e/specs-live.e2e.ts`; modify `apps/web/src/lib/features/dev-fixture/remote/fixture.remote.ts`, `tests/e2e/support/fixture.ts`.

- [ ] **Step 1:** Failing `specs-seed.test.ts` over in-memory durable docs and a changes stub, following design D10 step by step: after `seedSpecs`, living docs hold `rate-limit` (two requirements), product, constraints, `Cap`, `Unit`, decision 1 `Use SQLite` superseded by decision 2 `Use files` (via `supersede-sqlite`, written after `seed-docs` is applied so decision 2's id is known), `Per-IP cap` at version 2 (`tighten-limits`), and `add-cache` holds a lock and an open op on `Per-IP cap`; a second call changes no version, op, lock or change (keyed create returns the existing change); `{ repo: "other" }` seeds a separate project; the four changes are named exactly `seed-docs`, `supersede-sqlite`, `tighten-limits` and `add-cache` after the first and second calls; `seedSpecs` called with no argument passes validation (optional schema). Changes are created through `ChangesService.create({ projectId, base: <name>, key: <name>, priority: "normal", dependsOn: [], context: { summary, references: [], notes: [] } }, "user")`.
- [ ] **Step 2:** Implement `specs-seed.ts` and the `seedSpecs`, `addCapabilities`, `writeSpecDelta` commands with Valibot schemas; pass.
- [ ] **Step 3:** Helpers `seedSpecs`, `addCapabilities`, `writeSpecDelta` in `tests/e2e/support/fixture.ts`.
- [ ] **Step 4:** `specs-request-count.e2e.ts`: count `/_app/remote/` requests until quiet (reuse the `request-count.e2e.ts` quiet loop) for 1 vs 20 capabilities (each on its own project via `seedSpecs({ repo })` with a distinct name, then `addCapabilities`) and for a capability dialog with 1 vs 20 requirements; equal counts. Typing in the glossary search adds no remote request. Calling `getSpecs("no-such-project")` from the page rejects with status 404 and "Project not found".
- [ ] **Step 5:** `specs-live.e2e.ts` (each test on its own `seedSpecs({ repo })` project): open the view, `writeSpecDelta` change-requirement → badge appears without reload; `writeSpecDelta` add-term with `apply` → term appears; with a requirement dialog open, a new change writes it → "Content changed", Reload shows the badge.
- [ ] **Step 6:** `bun test tests/web/dev-fixture && bun run test:e2e`; commit `test(web-ui): seed specs and check specs requests and live updates`.

---

## Task 6: User journeys — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4, 6.5
**Difficulty:** Normal
**Blocked by:** Task 4, Task 5

Files: modify `tests/journeys/support/seed.ts`, `tests/repo/journeys-check.ts`, `tests/repo/journeys.test.ts`; create `tests/journeys/specs-view.journey.ts`, `.e2e/cache/**` entries.

- [ ] **Step 1:** Add `seedSpecs` to `FixtureFn`/exports in `seed.ts` and to `SEED_ALLOWED`; widen `journeys.test.ts` to parse every `openspec/specs/*/spec.md` plus `openspec/changes/*/specs/*/spec.md` excluding `archive`; `bun test tests/repo/journeys.test.ts` passes.
- [ ] **Step 2:** Write the 10 journeys (matrix below); `beforeEach`: `app.open("/")`, `resetFixture`, `const id = await seedSpecs(browser)`; open `/projects/<id>/specs` with `app.open`; actions through `agent.act`, checks with `expect` on roles and text only.
- [ ] **Step 3:** Record: `bun run test:journeys` with `E2E_MODEL_*` exported; then `bun run test:journeys:replay` passes; commit the new `.e2e/cache/` entries.
- [ ] **Step 4:** `bun run check && bun run test:e2e`; commit `test(web-ui): add specs view user journeys`.

Scenario ↔ journey matrix (title `<Requirement> / <Scenario>`):

| Requirement | Scenario |
|---|---|
| Specs view sections | Sections list the living docs |
| Glossary search | Search filters terms |
| Glossary search | No match |
| Item dialogs | Glossary term opens its dialog |
| Item dialog content | Capability opens its dialog |
| Item dialog content | Constraints opens its dialog |
| Item dialog related groups | Requirement opens from its capability |
| Item dialog related groups | Decision shows its successor |
| Item history | Requirement history names its changes |
| Being changed badges | Badge on the changed item |

---

## Scenario → test

`ui-specs-view`:
- Sections list the living docs → journey + `tests/web/specs/specs-view.test.ts`
- Empty project → `tests/web/specs/specs-view.test.ts`
- Capability row content → `tests/web/specs/specs-view.test.ts`
- Decision rows show status → `tests/web/specs/specs-view.test.ts`
- Glossary in term order → `tests/web/specs/specs-view.test.ts`
- Search filters terms → journey + `tests/web/specs/glossary-filter.test.ts`
- No match → journey + `glossary-filter.test.ts`
- Search makes no request → `tests/e2e/specs-request-count.e2e.ts`
- Glossary term opens its dialog → journey
- Removed item is not found → `tests/web/specs/doc-item-source.test.ts`
- Capability opens its dialog → journey + `specs.service.test.ts`
- Constraints opens its dialog → journey
- Requirement opens from its capability → journey
- Decision shows its successor → journey + `specs.service.test.ts`
- Requirement history names its changes → journey + `history.test.ts`
- History is not part of the list → `specs.service.test.ts` (`view` makes no `histories` call)
- Capability history includes its requirements → `specs.service.test.ts` + `history.test.ts`
- Badge on the changed item → journey + `badges.test.ts`
- Product lock badges the product → `badges.test.ts`
- No badge after the delta is gone → `specs.service.test.ts` (discard then `view`)
- Two changes on one item → `badges.test.ts`
- Requirement change badges its capability → `badges.test.ts`
- Capability lock badges its requirements → `badges.test.ts`
- Pending requirement add badges its capability → `badges.test.ts`
- One and twenty capabilities → `specs.service.test.ts` + `specs-request-count.e2e.ts`
- Unknown project → `tests/web/specs/project-guard.test.ts` + `specs-request-count.e2e.ts` (404 from the page)
- Dialog cost does not grow with requirements → `specs.service.test.ts` + `specs-request-count.e2e.ts`
- New badge appears live → `tests/e2e/specs-live.e2e.ts`
- Merged version appears live → `specs-live.e2e.ts`
- Other project ignored → `tests/web/specs/watch-specs.test.ts`
- Disconnect releases the subscription → `watch-specs.test.ts`
- Open dialog notices a new badge → `specs-live.e2e.ts` + `doc-item-source.test.ts`

`durable-docs`:
- Several items in one read → `packages/durable-docs/test/repository-contract.ts`
- One query for many ids → `packages/durable-docs/src/store/docs-repository.test.ts`
- Foreign and unknown ids skipped → `repository-contract.ts`
- Empty id list → `repository-contract.ts`
