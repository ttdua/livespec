# Verification Report

**Change**: `references-doc-items`
**Verified at**: `2026-12-24 20:26 UTC`
**Iteration**: `2`
**Verifier**: parent session, with independent evidence collected by `superspec.verifier`

All evidence below was collected on `4c091306` or, where named, on `44948b62`, the last commit with code. The two differ only in `tasks.md` and `apply.md`.

---

## 1. Structural Validation (`openspec validate references-doc-items --strict`)

- [x] The command passes for this change

**Result**:

```text
Change 'references-doc-items' is valid   (exit 0)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 18 of 18, and the work of each was found in the code

| Open task | Reason | Blocks archive? |
|---|---|---|
| none | | |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence
- [x] REMOVED: not applicable, the deltas have none
- [x] RENAMED: not applicable, the deltas have none

`docs/` is `packages/durable-docs/src/`; `features/` is `apps/web/src/lib/features/`.

| Requirement | Operation | Status | Evidence |
|---|---|---|---|
| Durable docs reference items | ADDED | Pass | `docs/server/item-source.ts:44-68`, `docs/server/index-ops.ts:28-40,118-139` |
| Capability and requirement reference items | ADDED | Pass | `docs/server/index-ops.ts:59-67,143-160` |
| Document reference items | ADDED | Pass | `docs/server/index-ops.ts:84-116` |
| Scenario reference items | ADDED | Pass | `docs/server/index-ops.ts:42-57,68-81` |
| Scenario reference ids | ADDED | Pass | `docs/server/scenario-id.ts:10-13`, `docs/references/index.ts:27-30` |
| Capability rename updates paths | ADDED | Pass | `docs/server/item-source.ts:26-42,59-61` |
| Apply on merge | MODIFIED | Pass | `docs/services/apply.ts:120-145`, `docs/store/docs-repository.ts:247-265` |
| Composition root | MODIFIED | Pass | `apps/web/src/lib/server/composition/wire.ts:51,365-373` |
| Spec items in the composer | ADDED | Pass | `wire.ts:373` feeds the index that `features/chat/server/chat.service.ts:121` searches |
| Composer prefilled from the dialog below | MODIFIED | Pass | `features/specs/server/spec-item.ts:168`, `features/chat/hooks/use-below-dialog.svelte.ts:25-26`, `features/chat/hooks/use-composer.svelte.ts:134` |
| Interactive references | MODIFIED | Pass | `features/references/domain/dialog-of.ts:21-43` |
| Two-panel dialog layout | MODIFIED | Pass | `features/timelines/domain/shaping-related.ts:49-82`, `features/timelines/server/timeline-facts.ts:159-194` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test: 113 of 113
- [x] The project test commands were run fresh in this step

| Command | Commit | Exit | Result |
|---|---|---|---|
| `LIVESPEC_TEST_WORKERS=3 task check` | `44948b62` | 0 | lint, web build, Rust and Go tests pass; unit tests: 10253 pass, 0 fail, 4 skipped (opt-in real agents) |
| `task e2e`, first run | `44948b62` | 201 | `APP_UNREACHABLE`: no test ran. See W1 |
| `task e2e`, second run | `4c091306` | 201 | technical 216 of 216; journeys `APP_UNREACHABLE`, no test ran |
| `task e2e:journeys:replay`, first run | `4c091306` | 201 | `APP_UNREACHABLE`: no test ran |
| `task e2e:journeys:replay`, second run | `4c091306` | 0 | journeys 212 of 212 |

No test failed in any run. Both browser groups are green on the same commit, but not in one `task e2e` command.

| Scenario | Test |
|---|---|
| Second version replaces the first; Removed item leaves the index; Draft is not indexed; Merged requirement is indexed; Merged capability is indexed; Documents are indexed by type; Superseded decision is closed; Scenario is indexed under its requirement; Renamed scenario leaves its old reference; Requirements follow the new name; Rename and edit in one merge | `packages/durable-docs/tests/server/item-source.test.ts` |
| Scenarios with the same name; Blank scenario name; Long scenario name | `packages/durable-docs/tests/server/index-ops.test.ts` (pure mapping, as planned) |
| Version events reach projectors before commit; Failing projector rolls the merge back | `packages/durable-docs/tests/services/merge-events.test.ts` |
| Empty delta releases locks; Merge produces new versions; Decisions numbered in write order; Rendering after merge equals the preview | `packages/durable-docs/tests/services/apply.test.ts` |
| Apply publishes after commit; Refused apply publishes nothing | `packages/durable-docs/tests/services/publish.test.ts` |
| Durable docs item source feeds the index; Living requirement is evidence | `tests/web/composition/doc-items.test.ts` |
| The 71 unchanged scenarios of Composition root | Existing tests under `tests/web/composition/` and `tests/web/dev-fixture/`, matched one by one by name |
| Choose a requirement; Choose a scenario | `tests/journeys/chat-spec-items.journey.ts` (see S1) |
| Prefilled spec chip is current; Scenario chip opens its requirement | `tests/journeys/chat-spec-items.journey.ts` |
| Prefilled chip; Draft is kept; Untouched prefill is replaced | `tests/journeys/chat-open.journey.ts` |
| Chip in a text; Chip opens the item; Forge chip opens the forge | `tests/journeys/reference-chips.journey.ts` |
| Markup in text is not rendered | `tests/e2e/reference-chips.check.ts` |
| Living scenario as a source | `tests/journeys/timeline-shaping.journey.ts`, `tests/web/timelines/timeline.service.test.ts` |
| Source of a scenario that is gone | `tests/journeys/timeline-shaping.journey.ts`, `tests/web/timelines/related.test.ts` |
| Related groups in fixed order; Related row content; Row of a kind without a dialog; Spec item without a living version; Living spec item as a source | `tests/e2e/dialogs.check.ts` |

A diff of each MODIFIED requirement against the main spec shows only the intended edits; no scenario was dropped.

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions D1 to D8 of design.md match the code
- [x] Contracts in plan.md match the code; apply.md records no deviation

| Contract | Result |
|---|---|
| `DocsTx.recordEvent`, `InMemoryDocsRepository.recorded`, `DocsDb`, `docsReads` | matched: `ports.ts:26-27`, `tests/store/in-memory-repository.ts:120-125`, `store/schema.ts:52`, `store/docs-repository.ts:104` |
| Entry `/references`: `DOCUMENT_TYPES`, `DocumentType`, `documentReferenceId`, `parseDocumentReferenceId`, `requirementOfScenario` | matched: `references/index.ts:1-30`, `package.json` |
| Entry `/server`: `docItemSource`, `scenarioReferenceId` | matched: `server/index.ts:1-2`, `package.json` |
| `docItemTitle` | matched: `domain/title.ts:5` |
| `docIndexOps`, `DocIndexInput`, and the table of index items per kind | matched: `server/index-ops.ts:10-21,59-160` |
| `ItemView.itemVersion`, `BelowDialog`, `referenceOf`, `dialogOf` | matched: `dialogs/domain/item-view.ts:9-10`, `use-composer.svelte.ts:42-45`, `references/domain/reference-of.ts:16`, `references/domain/dialog-of.ts:21-43` |
| `ShapingRelatedInput`, `referencesSpecItem` | matched: `timelines/domain/shaping-related.ts:35-40,92-93` |

**Drift warnings** (non-blocking): None

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean before this report

**Commit range**: `668ae7ba..4c091306` (this report follows it), `origin/main` `7f27f3f9` merged in.

`origin/main` moved to `f244b67b` (#400) during this verify. It shares no file with this branch, a trial merge has no conflict, and the main specs of the five modified requirements are the same. The tests were not run on that merge.

---

## Issues

**CRITICAL**: none

**WARNING**

- **W1. The e2e dev server did not come up in 60 s in 3 of 5 group starts** (`APP_UNREACHABLE`).
  - Other projects were using the machine; the load average was between 196 and 252 when the logs of those starts were read, and 74 and 86 at the starts of the two runs that passed.
  - Vite was ready in 2 to 3 s and in one case answered `GET /`, so the wait was on the first page, not on the start of the server. No code of the branch was shown to be involved, and none was ruled out by a run on main.
  - Recommendation: run `task e2e` once on the merged feature branch before the PR is merged. CI runs both groups after the merge to main.

**SUGGESTION**

- **S1.** "Choose a requirement" and "Choose a scenario" would pass if the picker inserted plain text. `insertChip` has unit tests, and the scenario chip journey clicks the sent chip. Assert a chip at the next recording of the file.
- **S2.** "Empty delta releases locks" asserts the event type but not that it carries the id of change A (`publish.test.ts:202`, there before this change). Assert the payload when that file changes next.
- **S3.** An open Shaping dialog does not refresh when living docs change (`timeline-stamps.ts`). It was so on main for the other spec sources, and no production flow changes living docs yet. Proposed for #46.
- **S4.** The `Sources` group shows a decision as `Use SQLite`, its chip and dialog as `1. Use SQLite`. It was so on main. Proposed for #353.
- **S5.** `openspec/specs/ui-shell-dialogs/spec.md:63` still says that living scenarios have no id. The delta replaces the sentence; check it after the sync.

**Closed since iteration 1**

- W1 of iteration 1 (binary checks timed out once) did not come back: 3 of 3 passed. Recorded in #307.
- W2 of iteration 1 (merge with #391) is done: `d5afef30` and Task 6.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: W1, every browser test passed on this commit but not in one uninterrupted `task e2e`
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Run `/opsx-continue` in this worktree to create the finalize artifact.
