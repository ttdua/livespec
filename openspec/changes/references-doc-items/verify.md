# Verification Report

**Change**: `references-doc-items`
**Verified at**: `2026-12-25 00:15 +07:00`
**Iteration**: `1`
**Verifier**: parent session, with independent evidence collected by `superspec.verifier`

---

## 1. Structural Validation (`openspec validate references-doc-items --strict`)

- [x] The command passes for this change

**Result**:

```text
Change 'references-doc-items' is valid   (exit 0)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked: 15 of 15, and the work of each was found in the code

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
| Durable docs reference items | ADDED | Pass | `docs/server/item-source.ts:44-68`, `docs/server/index-ops.ts:28-39,118-137` |
| Capability and requirement reference items | ADDED | Pass | `docs/server/index-ops.ts:59-68,148-157` |
| Document reference items | ADDED | Pass | `docs/server/index-ops.ts:84-116` |
| Scenario reference items | ADDED | Pass | `docs/server/index-ops.ts:41-57,69-80` |
| Scenario reference ids | ADDED | Pass | `docs/server/scenario-id.ts:10-13`, `docs/references/index.ts:27-30` |
| Capability rename updates paths | ADDED | Pass | `docs/server/item-source.ts:25-41,57-60` |
| Apply on merge | MODIFIED | Pass | `docs/services/apply.ts:120-145`, `docs/store/docs-repository.ts:247-249` |
| Composition root | MODIFIED | Pass | `apps/web/src/lib/server/composition/wire.ts:366` |
| Spec items in the composer | ADDED | Pass | `wire.ts:366` feeds the index the picker already reads |
| Composer prefilled from the dialog below | MODIFIED | Pass | `features/specs/server/spec-item.ts:168`, `features/chat/hooks/use-below-dialog.svelte.ts:25-26`, `features/chat/hooks/use-composer.svelte.ts:134` |
| Interactive references | MODIFIED | Pass | `features/references/domain/dialog-of.ts:21-34` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test commands were run fresh in this step

All runs on `59e72924`, in the worktree.

| Command | Exit | Result |
|---|---|---|
| `task check` | 0 | lint, web build, Rust and Go tests pass; unit tests: 9671 run, 0 fail, 4 skipped (opt-in real agents) |
| `task e2e`, first run | 201 | technical 167 of 170, 3 failures in `tests/e2e/binary.check.ts`; journeys not reached. See W1 |
| `task e2e:technical:replay -- tests/e2e/binary.check.ts`, twice | 0, 0 | 3 of 3 each time |
| `task e2e`, second run, same commit and same binary | 0 | technical 170 of 170, journeys 180 of 180 |

| Scenario | Test |
|---|---|
| Second version replaces the first; Removed item leaves the index; Draft is not indexed | `packages/durable-docs/tests/server/item-source.test.ts` |
| Merged requirement is indexed; Merged capability is indexed | same file |
| Documents are indexed by type; Superseded decision is closed | same file |
| Scenario is indexed under its requirement; Renamed scenario leaves its old reference | same file |
| Requirements follow the new name; Rename and edit in one merge | same file |
| Scenarios with the same name; Blank scenario name; Long scenario name | `packages/durable-docs/tests/server/index-ops.test.ts` (pure mapping) |
| Version events reach projectors before commit; Failing projector rolls the merge back | `packages/durable-docs/tests/services/merge-events.test.ts` |
| Empty delta releases locks; Merge produces new versions; Decisions numbered in write order; Rendering after merge equals the preview | `packages/durable-docs/tests/services/apply.test.ts` |
| Apply publishes after commit; Refused apply publishes nothing | `packages/durable-docs/tests/services/publish.test.ts` |
| Durable docs item source feeds the index; Living requirement is evidence | `tests/web/composition/doc-items.test.ts` |
| The 71 unchanged scenarios of Composition root | Existing tests. The delta block equals the main spec except the item source phrase and the two scenarios above. 70 names were found as test names by a search; "Bundled pack is installed and resolvable" is `tests/web/composition/wire.test.ts:403`, "workflow packs: bundled pack, guard and pack skills" |
| Choose a requirement; Choose a scenario | `tests/journeys/chat-spec-items.journey.ts` (see S1) |
| Prefilled spec chip is current; Scenario chip opens its requirement | `tests/journeys/chat-spec-items.journey.ts` |
| Prefilled chip; Draft is kept; Untouched prefill is replaced | `tests/journeys/chat-open.journey.ts` |
| Chip in a text; Chip opens the item; Forge chip opens the forge | `tests/journeys/reference-chips.journey.ts` |
| Markup in text is not rendered | `tests/e2e/reference-chips.check.ts` |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions D1 to D7 of design.md match the code
- [x] Contracts in plan.md match the code; apply.md records no deviation

| Contract | Result |
|---|---|
| `DocsTx.recordEvent`, `InMemoryDocsRepository.recorded`, `DocsDb`, `docsReads` | matched: `ports.ts:27`, `tests/store/in-memory-repository.ts:122`, `store/schema.ts:52`, `store/docs-repository.ts:104` |
| Entry `/references`: `DOCUMENT_TYPES`, `DocumentType`, `documentReferenceId`, `parseDocumentReferenceId`, `requirementOfScenario` | matched: `references/index.ts:1-30`, `package.json:8` |
| Entry `/server`: `docItemSource`, `scenarioReferenceId` | matched: `server/index.ts:1-2`, `package.json:9` |
| `docItemTitle` | matched: `domain/title.ts:5` |
| `docIndexOps`, `DocIndexInput`, and the table of index items per kind | matched: `server/index-ops.ts:10-21,143`; every row compared |
| `ItemView.itemVersion`, `BelowDialog`, `referenceOf`, `dialogOf` | matched: `dialogs/domain/item-view.ts:10`, `use-composer.svelte.ts:43`, `references/domain/reference-of.ts`, `references/domain/dialog-of.ts:28-44` |

**Drift warnings** (non-blocking): None

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean before this report

**Commit range**: `668ae7ba..59e72924` (15 commits; this report follows it)

---

## Issues

**CRITICAL**: none

**WARNING**

- **W1. The binary checks failed once.** All 3 tests of `tests/e2e/binary.check.ts` waited 15 s for the started binary to print its URL.
  - The same binary then started in 1 to 2 s in 3 direct starts, passed the file twice and passed the second full run. The load average was between 88 and 137 in the failing run's surroundings and in the passing runs, so load alone does not explain it.
  - The cause is not known. Each test starts a fresh copy of a 108 MB binary, and the macOS security services logged their highest activity in those minutes; a slow first scan is possible but not shown.
  - The change was not shown to be involved: the tests start the server on an empty data directory, and no server start code changed except one more item source in `wire.ts`.
  - Recommendation: propose it as a part of #307 (browser checks on a busy machine).
- **W2. The merge with `origin/main` (`7f27f3f9`, #391) needs more than the two conflicts named in apply.md.** Not type-checked yet; read from `origin/main`.
  - `features/timelines/domain/spec-items.ts:4` of main imports `DOCUMENT_TYPES` from `features/references/domain.ts`, which this change removed. Recommendation: use `documentReferenceId` and `docItemTitle` there, keep the `shaping` kind in `reference-of.ts`, then type-check.
  - Main's `ui-shell-dialogs`, "Two-panel dialog layout", says a scenario source always shows its kind alone "because living scenarios have no id". This change makes the reason false. Recommendation: after the merge, let `livingSpecItem` find a scenario by its reference id and change that sentence, as a new iteration with a delta for that requirement.
  - Both browser groups must be replayed after the merge.

**SUGGESTION**

- **S1.** "Choose a requirement" and "Choose a scenario" would pass if the picker inserted plain text. `insertChip` has unit tests, and the scenario chip journey clicks the sent chip. Assert a chip at the next recording of the file.
- **S2.** No test opens the chip of a renamed scenario, which says `not found` and still opens its requirement (design D4). The mapping does not depend on the resolution (`use-reference-chip.svelte.ts`). Add a case when that hook changes.
- **S3.** A review finding located at a spec item cannot be closed `fixed` before the merge. Recorded in #40 with acceptance criteria: https://github.com/ttdua/livespec/issues/40#issuecomment-8039795387

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: W1 (one unexplained failure of the binary checks, passed since) and W2 (work needed when merging `main`)
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Decide W2, then run `/opsx-continue` in this worktree to create the finalize artifact.
