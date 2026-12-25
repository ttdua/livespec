# Durable Docs Reference Items Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Living capabilities, requirements, scenarios and documents are found by `@` search and their chips resolve to their current state.

**Architecture:** `applyOnMerge` records its `doc.version-created` events in the merge transaction. An item source in `@livespec/durable-docs/server` turns each event into index operations, which the existing references projector applies in the same transaction. The web app maps the new references to spec dialogs through id formats shared from `@livespec/durable-docs/references`.

**Tech Stack:** Bun, TypeScript, Kysely on SQLite, SvelteKit 3, `bun:test`, e2e Army.

## Global Constraints

- No migration and no external dependency. The only new workspace dependency is `@livespec/references` in `packages/durable-docs`.
- Inside a transaction, query only through the handle the source receives; the outer `db` deadlocks.
- No type assertion, lint suppression or comment other than JSDoc in production code.
- Tests live in `packages/durable-docs/tests/`, `tests/web/`, `tests/repo/` and `tests/journeys/`, never under `src/`.
- `packages/durable-docs/src/index.ts` must not reach `node:crypto`; `src/references/index.ts` must have no runtime import.
- The path separator is ` › ` (space, U+203A, space).
- TDD: see each new test fail for the stated reason before implementing.

## Review Focus

- One merge adds a capability and its requirement, in any operation order → the requirement's path has the capability's name (Task 2, "Merged requirement is indexed" with the requirement's event first).
- One merge renames a capability and edits its requirement → version 3 under the new name (Task 2).
- One merge removes a capability → its requirements and scenarios leave the index too (Task 2).
- Two projects have a requirement with the same name → a merge in one changes nothing in the other's index (Task 2).
- A scenario reference id without `:` (the dev fixture's `sc-fixture`) → the chip opens nothing and does not throw (Task 4).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `DocsTx` | modified | `+ recordEvent(event: DomainEvent): void`; "Records a domain event of this transaction; projectors see it before the commit." | yes (`@livespec/durable-docs`) |
| `InMemoryDocsRepository` | modified | `+ readonly recorded: readonly DomainEvent[]`: events of committed transactions, in order | yes (`@livespec/durable-docs/testing`) |
| `DocsDb` | new | `DocsTables & OutboxTables` | yes (`@livespec/durable-docs`) |
| `docsReads` | new | `(db: Kysely<DocsDb>) => Pick<DocsTx, "living" \| "history" \| "histories">`, in `src/store/docs-repository.ts`; `createTx` uses it for these reads | no |
| `@livespec/durable-docs/references` | new | package export `./src/references/index.ts` | yes |
| `DOCUMENT_TYPES`, `DocumentType` | new | `["product", "constraints", "decision", "term"] as const` and its union | yes (`/references`) |
| `documentReferenceId` | new | `(type: DocumentType, itemId: string) => string`: `<type>:<itemId>` | yes (`/references`) |
| `parseDocumentReferenceId` | new | `(id: string) => { readonly type: DocumentType; readonly itemId: string } \| undefined`: cuts at the first `:`; `undefined` for an unknown type or an empty item id | yes (`/references`) |
| `requirementOfScenario` | new | `(id: string) => string \| undefined`: the part before the last `:`; `undefined` when there is no `:` or that part is empty | yes (`/references`) |
| `docItemTitle` | new (moved from `itemTitle` in `features/specs/server/spec-item.ts`) | `(item: VersionContent) => string`; same titles as today | yes (`@livespec/durable-docs`) |
| `scenarioReferenceId` | new | `(requirementId: DocId, name: string) => string`: `<requirementId>:<first 16 hex of sha256(name)>` | yes (`/server`) |
| `docIndexOps` | new | `(input: DocIndexInput) => readonly IndexOp[]` | no |
| `DocIndexInput` | new | union: `Readonly<{ version: VersionByKind["requirement"]; previous: ItemVersion \| undefined; capabilityName: string }>` for a requirement that is not removed, `Readonly<{ version: ItemVersion; previous: ItemVersion \| undefined }>` otherwise. If the compiler cannot narrow it, split `docIndexOps` into one function per variant | no |
| `docItemSource` | new | `ItemSource<DocsDb>`, name `durable-docs`, event types `["doc.version-created"]` | yes (`/server`) |
| `@livespec/durable-docs/server` | new | package export `./src/server/index.ts` with `docItemSource`, `scenarioReferenceId` | yes |
| `ItemView` | modified | `+ itemVersion?: number`: "Version number of the item, for a reference to it; absent when the kind has none." | no |
| `BelowDialog` | modified | the loaded variant gets `readonly itemVersion?: number` | no |
| `referenceOf` | modified | `(ref: DialogRef, version?: number) => Reference \| undefined`; default 1; applied to spec kinds only, other kinds keep version 1 | no |
| `dialogOf` | modified | same signature; `scenario` maps to `spec-requirement` of `requirementOfScenario(id)` | no |
| `ShapingRelatedInput` | modified (Task 6) | `+ scenarioNames: ReadonlyMap<string, string>`: "Names of the living scenarios by reference id; empty when no source names one." | no |
| `referencesSpecItem` | modified (Task 6) | same signature; also true for a scenario source | no |

Index item per kind (all with `open: true` and `state: "living"` unless noted, `version` and `updatedAt` from the `ItemVersion`):

| Kind | id | title | path | text |
|---|---|---|---|---|
| capability | item id | `docItemTitle` | `""` | purpose, then each owned path, joined by `\n` |
| requirement | item id | `docItemTitle` | capability name | requirement text |
| scenario | `scenarioReferenceId` | scenario name | `<capability name> › <requirement name>` | WHEN lines, then THEN lines, joined by `\n` |
| document | `documentReferenceId` | `docItemTitle` | document type | text, body or definition; a decision's `state` is its status and `open` is `status === "accepted"` |

---

## Task 1: Version events in the merge transaction — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/durable-docs/src/ports.ts`, `packages/durable-docs/src/store/docs-repository.ts`, `packages/durable-docs/src/store/schema.ts`, `packages/durable-docs/src/index.ts`, `packages/durable-docs/src/services/apply.ts`, `packages/durable-docs/tests/store/in-memory-repository.ts`, `packages/durable-docs/tests/store/docs-repository.test.ts`, `packages/durable-docs/tests/store/in-memory-repository.test.ts`, `packages/durable-docs/tests/repository-contract.ts`, `packages/durable-docs/tests/services/harness.ts`
- Create: `packages/durable-docs/tests/services/merge-events.test.ts`

**Interfaces:** Produces `DocsTx.recordEvent`, `InMemoryDocsRepository.recorded`, `DocsDb`.

- [ ] **Step 1:** Give the contract's `Made` and the harness's `Backend` a `recorded(): readonly DomainEvent[]`. For SQLite it is filled by a projector attached with `attachProjectors` that pushes the events it receives; for the in-memory repository it reads `recorded`. Expose it on `Harness`. Tests compare with a copy taken after seeding, because `seed` merges too.
- [ ] **Step 2:** Contract tests: "a committed transaction records its events in order" (two `recordEvent` calls → both, in order) and "a rejected transaction records none" (in-memory: `recorded` is `[]`; SQLite: the projector is not called). Run `bun test packages/durable-docs` → FAIL, `recordEvent` is not a function.
- [ ] **Step 3:** Add `recordEvent` to `DocsTx`. SQLite: `transact<DocsDb, DomainEvent, T>` and `createTx(uow)` forwarding to `uow.recordEvent`. In-memory: collect per transaction, append to the committed list on success. → PASS.
- [ ] **Step 4:** `merge-events.test.ts` with `forEachRepository`: "Version events reach projectors before commit" (two glossary terms applied while A holds locks: `h.recorded()` equals `result.value.events`, no `doc.locks-changed` in it) and "a refused apply records nothing" (`h.recorded()` equals the copy taken before the apply). SQLite only, on a store the test builds itself with `createTestStore`, `createDocsRepository` and `createDurableDocs` (the harness does not expose its store): "Failing projector rolls the merge back": attach a projector that throws; `applyOnMerge` rejects, `living` is `[]`, `delta(A)` and `locks(P)` equal their values before, no event was published. Run → FAIL, nothing recorded.
- [ ] **Step 5:** In `applyOnMerge`, build the events once, record each through `tx`, return the same array. → PASS.
- [ ] **Step 6:** Run `bun test packages/durable-docs tests/web/specs tests/web/dev-fixture` and `task lint:types` → PASS. Commit `feat(durable-docs): record version events in the merge transaction (#233)`.

---

## Task 2: Durable docs item source — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `packages/durable-docs/src/references/index.ts`, `packages/durable-docs/src/domain/title.ts`, `packages/durable-docs/src/server/index.ts`, `packages/durable-docs/src/server/scenario-id.ts`, `packages/durable-docs/src/server/index-ops.ts`, `packages/durable-docs/src/server/item-source.ts`, `packages/durable-docs/tests/references/reference-ids.test.ts`, `packages/durable-docs/tests/domain/title.test.ts`, `packages/durable-docs/tests/server/index-ops.test.ts`, `packages/durable-docs/tests/server/item-source.test.ts`, `tests/repo/durable-docs-entries.test.ts`
- Modify: `packages/durable-docs/package.json`, `bun.lock`, `packages/durable-docs/src/index.ts`, `packages/durable-docs/src/store/docs-repository.ts`

**Interfaces:** Consumes `DocsTx.recordEvent`, `DocsDb`. Produces the entries `/references` and `/server`, `docItemTitle`.

- [ ] **Step 1:** `durable-docs-entries.test.ts`: the root, `references`, `server` and `testing` entries import; runtime dependencies are exactly `@livespec/contracts`, `@livespec/references`, `@livespec/store`, `kysely`, `valibot`; the source of `src/references/index.ts` has no import other than `import type`; no file reachable from `src/index.ts` by relative imports contains `node:crypto` or lies in `src/server/`. → FAIL. Add the exports to `package.json` and the dependency with `bun install`.
- [ ] **Step 2:** `reference-ids.test.ts`: `documentReferenceId("term", "d1")` is `"term:d1"` and parses back; `parseDocumentReferenceId` of `"other:d1"`, `"nocolon"` and `"term:"` is `undefined`; `requirementOfScenario("d1:0123456789abcdef")` is `"d1"`; of `"sc-fixture"` and `":x"` is `undefined`. Implement.
- [ ] **Step 3:** `title.test.ts`: one assertion per kind (`rate-limit`, `Per-IP cap`, `Product`, `Constraints`, `Unit`, `1. Use SQLite`). Implement `docItemTitle` with the package's `assertNever`; export it from the root.
- [ ] **Step 4:** `index-ops.test.ts`, pure, asserting whole `IndexOp` values: each kind per the table above; a superseded decision; a removed version of each kind gives `remove`, for a requirement also one `remove` per distinct scenario name; "Scenarios with the same name"; "Blank scenario name" (`""` and `"  "`); "Long scenario name" (500 characters: `id.length <= 200`, no whitespace); a previous version with scenarios `a`, `b` and a new one with `b`, `c` → `remove` of `a` only, upserts of `b` and `c`. Implement `scenarioReferenceId` and `docIndexOps`.
- [ ] **Step 5:** `item-source.test.ts` on a store with `docsMigrations` and `referencesMigrations`, `attachProjectors(db, [createReferencesProjector<DB>([docItemSource], (x) => x)])`, `createDurableDocs` with contract fakes and a `ManualClock` advanced between merges; read back with `createReferenceSearch`. One test per scenario of the durable-docs delta spec that the "Scenario → test" list assigns to this file, plus:
  - "a requirement written before its capability's rename in one merge has the new path";
  - "another project's items are untouched";
  - "adding capabilities reads no living docs" (count statements with a Kysely plugin, as `docs-repository.test.ts` does: a merge adding 5 capabilities and one adding 10 differ by the same number of statements per capability);
  - "a rename keeps the capability's other requirements at their version and update time" (two requirements).
  Run → FAIL, no such export.
- [ ] **Step 6:** Extract `docsReads` in `docs-repository.ts`. Implement `docItemSource.read`:
  1. Ignore any event that is not `doc.version-created`.
  2. Read `history(projectId, docId)`; `version` is the last entry and `previous` the one before it. An empty history gives no operation.
  3. For a requirement that is not removed, `capabilityName` is the name in the last version of its capability. A capability without a version is a corrupt row: throw an error naming the requirement.
  4. For a capability that is not removed, has a `previous` version and a name other than that version's, add the operations of each living requirement of it: ids from `living`, versions from one `histories` call so their creation time is kept, with the new name and `previous: undefined`. A capability at version 1 reads nothing more.
  → PASS.
- [ ] **Step 7:** Run `bun test packages/durable-docs packages/references tests/repo` and `task lint` → PASS. Commit `feat(durable-docs): index living docs as reference items (#233)`.

---

## Task 3: Wiring — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Easy
**Blocked by:** Task 2

**Files:**
- Create: `tests/web/composition/doc-items.test.ts`
- Modify: `apps/web/src/lib/server/composition/wire.ts`

**Interfaces:** Consumes `docItemSource`.

- [ ] **Step 1:** `doc-items.test.ts` with `setup` and `writeRequirement` of `support/units-world.ts`: "Durable docs item source feeds the index": create a change, `writeRequirement`, `applyOnMerge` through `DurableDocsToken`; `search(projectId, "req:per-ip")` maps to `[["requirement", "Per-IP cap", "rate-limit"]]` (kind, title, path). → FAIL, `[]`.
- [ ] **Step 2:** Add `docItemSource` after `shapingItemSource` in `wire.ts`. → PASS.
- [ ] **Step 3:** "Living requirement is evidence": on a started change, open a `question` through the requests service with evidence `{ kind: "requirement", id, version: 1 }` → `ok`; with id `doc-gone` → error code `unresolved-evidence`. Build the request content as `openQuestion` in `features/dev-fixture/server/chat-seed.ts` does.
- [ ] **Step 4:** Run `bun test tests/web/composition` → PASS. Commit `feat(web): feed durable docs to the reference index (#233)`.

---

## Task 4: Chips and prefill in the web app — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:**
- Create: `apps/web/src/lib/features/references/domain/dialog-document-types.ts`
- Modify: `apps/web/src/lib/features/references/domain/dialog-of.ts`, `apps/web/src/lib/features/references/domain/reference-of.ts`, `apps/web/src/lib/features/specs/server/spec-item.ts`, `apps/web/src/lib/features/dialogs/domain/item-view.ts`, `apps/web/src/lib/features/chat/hooks/use-below-dialog.svelte.ts`, `apps/web/src/lib/features/chat/hooks/use-composer.svelte.ts`, `tests/web/references/dialog-of.test.ts`, `tests/web/references/reference-of.test.ts`, `tests/web/specs/specs.service.test.ts`

**Interfaces:** Consumes `/references` and `docItemTitle`.

- [ ] **Step 1:** `dialog-of.test.ts`: `{ kind: "scenario", id: "d1:0123456789abcdef" }` → `{ kind: "spec-requirement", id: id("d1") }`; `{ kind: "scenario", id: "sc-fixture" }` → `undefined`. → FAIL. Implement with `requirementOfScenario` and `parseDocumentReferenceId`.
- [ ] **Step 2:** `reference-of.test.ts`: `referenceOf(spec("spec-requirement", "d1"), 3)?.version` is 3, the same for `spec-term`; `referenceOf({ kind: "change", id: "c1" }, 3)?.version` is 1. → FAIL. Implement; move the map from spec dialog kind to `DocumentType` to `dialog-document-types.ts`, imported by both files and not exported from `features/references/domain.ts`, and delete the old `DOCUMENT_TYPES`. The JSDoc of `FIRST_VERSION` says it is the version of kinds without a dialog version.
- [ ] **Step 3:** `specs.service.test.ts`: the view of a requirement changed once has `itemVersion` 2. → FAIL. Set it in `assembleItem`, after renaming the local function `itemVersion` (the digest) to `viewDigest`. Replace `itemTitle` by `docItemTitle` and delete the local function.
- [ ] **Step 4:** Pass `itemVersion` from `use-below-dialog` to `referenceOf` in the composer's prefill, omitting the key when it is absent. Task 5's journey covers it.
- [ ] **Step 5:** Run `bun test tests/web`, `task lint` and `task build:web` → PASS. Commit `feat(web): open and prefill spec references at their version (#233)`.

---

## Task 5: Journeys and the full check — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Normal
**Blocked by:** Task 3, Task 4

**Files:**
- Create: `tests/journeys/chat-spec-items.journey.ts`
- Modify: `.e2e/cache/**` (recordings only)

**Interfaces:** Consumes `seedSpecs`, `seedChat({ repo: SPECS_REPO })`, `openPage`. No new seed function.

- [ ] **Step 1:** Read the skills `e2e-army-testing` and `e2e-army-browser`. Write four journeys on `seedSpecs` data, where `Per-IP cap` is at version 2 with scenario `Per-IP cap holds`:
  - `Spec items in the composer / Choose a requirement`: type `@req:per-ip`, choose `Per-IP cap`; the composer contains `Per-IP cap` and not `@req:`.
  - `Spec items in the composer / Choose a scenario`: type `@sc:per-ip`; the `References` listbox has one option, containing `rate-limit › Per-IP cap`; choosing it puts `Per-IP cap holds` in the composer.
  - `Composer prefilled from the dialog below / Prefilled spec chip is current`: open the chat from the `Per-IP cap` dialog and send; the message's chip contains `living` and not `changed`.
  - `Interactive references / Scenario chip opens its requirement`: choose the scenario, send, click its chip; the top dialog's heading is `Per-IP cap`.
- [ ] **Step 2:** `task e2e:journeys:record -- --workers 1 tests/journeys/chat-spec-items.journey.ts`, then `bun fmt --no-script .e2e/cache`. All four pass.
- [ ] **Step 3:** `task e2e`. A failure caused by a spec chip that now shows its kind and state is recorded again for that file only; any other failure is a defect to fix, not to record over.
- [ ] **Step 4:** `task check` → PASS. Commit `test(journeys): spec items in the chat (#233)`.

---

## Task 6: Scenario sources of a Shaping — implements 6

**Covers:** 6.1, 6.2, 6.3
**Difficulty:** Normal
**Blocked by:** Task 5

**Files:**
- Modify: `apps/web/src/lib/features/timelines/domain/shaping-related.ts`, `apps/web/src/lib/features/timelines/domain/spec-items.ts`, `apps/web/src/lib/features/timelines/domain/reference-view.ts` (JSDoc only), `apps/web/src/lib/features/timelines/server/timeline-facts.ts`, `apps/web/src/lib/features/dev-fixture/server/timeline-seed.ts`, `tests/web/timelines/related.test.ts`, `tests/web/timelines/timeline.service.test.ts`, `tests/web/dev-fixture/timeline-seed.test.ts`, `tests/journeys/timeline-shaping.journey.ts`, `.e2e/cache/**` (recordings only)

**Interfaces:** Consumes `scenarioReferenceId` (`@livespec/durable-docs/server`, server files only) and the `scenario` mapping of `dialogOf`.

- [ ] **Step 1:** `related.test.ts`: with `scenarioNames` holding `r1:0123456789abcdef` → `Over cap`, the source `scenario/r1:0123456789abcdef` gives `itemKind` `scenario`, label `Over cap` and its `ref`, and `referenceView` opens `spec-requirement` of `r1`. "Source of a scenario that is gone": an id outside the map gives the label `Scenario` and the view `text`. → FAIL. Implement.
- [ ] **Step 2:** `timeline.service.test.ts`, "Living scenario as a source": a living requirement with scenario `Over cap` and a source with its `scenarioReferenceId`; the title is `Over cap` and `docs.living` is read once. "a Shaping without a spec source reads no docs" still passes. → FAIL. Build the map in `readShapingSurroundings`; a scenario with a blank name is left out.
- [ ] **Step 3:** Correct the JSDoc that this change made false: `livingSpecItem` ("as always for a scenario, which has no id of its own"), `namesSpecItem` ("though it has no id to be found by") and `reference-view.ts` ("an item the index does not hold (living spec items)").
- [ ] **Step 4:** Give the fixture `shaping-spec-source` a second source, the scenario of `Cap per IP`, and return the scenario's id by name. The scenario's name must not match `/Cap per IP/`, which `tests/e2e/dialogs.check.ts` uses for the requirement.
- [ ] **Step 5:** Journey `Two-panel dialog layout / Living scenario as a source` in `timeline-shaping.journey.ts`: the row shows the kind and the name; clicking it opens a second dialog with heading `Cap per IP`. Record it, then `bun fmt --no-script .e2e/cache`.
- [ ] **Step 6:** `task check` and `task e2e` → PASS; a recording made stale by the merge or by the second source is recorded again, nothing else. Commit `feat(web): name the scenario sources of a Shaping (#233)`.

---

## Scenario → test

durable-docs, `packages/durable-docs/tests/server/item-source.test.ts` unless noted (test named after the scenario):

- Second version replaces the first → `item-source.test.ts`
- Removed item leaves the index → `item-source.test.ts`
- Draft is not indexed → `item-source.test.ts`
- Merged requirement is indexed → `item-source.test.ts`
- Merged capability is indexed → `item-source.test.ts`
- Documents are indexed by type → `item-source.test.ts`
- Superseded decision is closed → `item-source.test.ts`
- Scenario is indexed under its requirement → `item-source.test.ts`
- Renamed scenario leaves its old reference → `item-source.test.ts`
- Scenarios with the same name → `tests/server/index-ops.test.ts`
- Blank scenario name → `tests/server/index-ops.test.ts`
- Long scenario name → `tests/server/index-ops.test.ts`
- Requirements follow the new name → `item-source.test.ts`
- Rename and edit in one merge → `item-source.test.ts`
- Version events reach projectors before commit → `tests/services/merge-events.test.ts`
- Failing projector rolls the merge back → `tests/services/merge-events.test.ts`
- Empty delta releases locks, Apply publishes after commit, Refused apply publishes nothing → `tests/services/publish.test.ts` (existing)
- Merge produces new versions, Decisions numbered in write order, Rendering after merge equals the preview → `tests/services/apply.test.ts` (existing)

composition-root:

- Durable docs item source feeds the index → `tests/web/composition/doc-items.test.ts`
- Living requirement is evidence → `tests/web/composition/doc-items.test.ts`
- Every other scenario of "Composition root" is unchanged → existing tests in `tests/web/composition/`

ui-chat:

- Choose a requirement → `tests/journeys/chat-spec-items.journey.ts`
- Choose a scenario → `tests/journeys/chat-spec-items.journey.ts`
- Prefilled spec chip is current → `tests/journeys/chat-spec-items.journey.ts`
- Prefilled chip, Draft is kept, Untouched prefill is replaced → `tests/journeys/chat-open.journey.ts` (existing)

ui-shell-dialogs:

- Scenario chip opens its requirement → `tests/journeys/chat-spec-items.journey.ts`
- Living scenario as a source → `tests/journeys/timeline-shaping.journey.ts`, `tests/web/timelines/timeline.service.test.ts`
- Source of a scenario that is gone → `tests/web/timelines/related.test.ts`
- Related groups in fixed order, Related row content, Row of a kind without a dialog, Spec item without a living version, Living spec item as a source → `tests/e2e/dialogs.check.ts` and the journeys of #391 (existing)
- Chip in a text, Chip opens the item, Forge chip opens the forge → `tests/journeys/reference-chips.journey.ts` (existing)
- Markup in text is not rendered → `tests/e2e/reference-chips.check.ts` (existing)
