# Apply Receipt

**Change**: `references-doc-items`
**Iteration**: `2`
**Applied at**: `2026-12-24T19:00:43Z`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`; task, fix and whole-branch reviews `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.references-doc-items`
- **Worktree branch**: `references-doc-items`
- **Feature branch**: `change/references-doc-items` (created at the scaffold commit `668ae7ba`, because the session already ran in a worktree on the change-named branch)
- **Base branch**: `main` (branched from `b16474c6`; `7f27f3f9` merged in iteration 2)

---

## Commits

- **Range**: `668ae7ba..44948b62` (the tick of group 6 and this receipt follow it)
- **Count**: `18` on the first-parent line, lane merges and the merge of `origin/main` included
- Iteration 1: `668ae7ba..65647ed3`. Final whole-branch review: PASS.
- Iteration 2: `d5afef30` (merge of `origin/main` `7f27f3f9`), `584bcdd2` (artifacts), `63fce66b` (Task 6), `44948b62` (fix wave). It closes warning W2 of the first verify, as the user decided.
- On `63fce66b`, by the implementer: `task check` exit 0 and `task e2e` exit 0 (technical 216/216, journeys 211/211). `/opsx-verify` runs both again on the final commit.
- Whole-branch review of `origin/main..63fce66b`: PASS, 6 minor findings. Re-review of the fix wave: PASS.

---

## Tasks

- **Completed**: `18 of 18` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

---

## Contract deviations

none

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `sequential` | `668ae7ba..bb0842e0` | PASS | none |
| 2 | `sequential` | `bc330f6d..d63dfcb2` | PASS; its 4 minors fixed in `d63dfcb2` | none |
| 3 | `references-doc-items--task-3` | `de20edc6..3bdb896c` | PASS after 1 fix round | `383784be` |
| 4 | `references-doc-items--task-4` | `de20edc6..688340b0` | PASS | `05087dc3` |
| 5 | `sequential` | `bd28b81c..376c80ba` | PASS | none |
| 6 | `sequential` | `584bcdd2..44948b62` | PASS; 1 fix wave | none |

---

## Rulings

- The client import guard of the web tests (`tests/web/support/client-imports.ts`) allows exactly `@livespec/durable-docs/references`, pinned by a test. Design D4 needs it and the entry has no runtime import. The file was not in the plan's list for Task 4.
- The composer hook that passes the item version has no unit test; the journey "Prefilled spec chip is current" covers it and was seen to fail without the version.
- `tests/journeys/support/seed.ts` got the existing fixture scenario `shaping-spec-source` in its type union, outside the file list of Task 6: the planned journey cannot name it otherwise.
- The fix wave added the journey "Source of a scenario that is gone", which the plan had covered by a unit test only, because AGENTS.md asks for one journey per user-facing scenario.

---

## Findings not fixed here

| Finding | Why not here | When |
|---|---|---|
| A review finding located at a spec item cannot be closed `fixed` before the merge: the fix check compares index versions, and drafts are not indexed | Indexing only living docs is an approved decision, and nothing calls `submitFindings` in production yet | #40, recorded there with acceptance criteria |
| Journeys "Choose a requirement" and "Choose a scenario" would pass if the picker inserted plain text | `insertChip` has unit tests and the scenario chip journey clicks the sent chip | At the next recording of `chat-spec-items.journey.ts` |
| A merge reads a capability's history once per requirement event | The results are correct and no production flow writes docs yet | When #40 or #48 brings real writers and a merge is measured slow |
| An open Shaping dialog does not refresh when living docs change: `timeline-stamps.ts` does not follow `doc.version-created` | It was so on main for the other spec sources, and no production flow changes living docs yet | With #46, the first flow that merges docs; proposed, not recorded there yet |
| The `Sources` group shows a decision as `Use SQLite`, its chip and dialog as `1. Use SQLite` | It was so on main | With #353 (exact facts in the timeline dialogs); proposed, not recorded there yet |
| Which scenarios can be referenced, and the document type of a doc kind, are each written twice (`timeline-facts.ts` and `spec-items.ts`, `index-ops.ts`) | One copy needs a new public export of `durable-docs`, which is the user's decision; both copies agree and are tested | When either rule changes |
| The client import guard scans `features/specs` and `features/timelines` only | It covered no more before this change | #268 |

---

## Notes for verify

- The merge took `reference-of.ts` and its test from both sides and moved `timelines/domain/spec-items.ts` to `documentReferenceId`.
- On a machine with a load average above 200, unit tests hit their 5 s limit and the e2e dev server did not come up in 60 s (`APP_UNREACHABLE`). `LIVESPEC_TEST_WORKERS=3` made `task check` pass; no limit was raised.
- The browser tests need Chrome for Testing 159.0.8154.59. This run used `CHROME_HEADLESS_SHELL_PATH=/tmp/chs-159.s1AkJv/x/chrome-headless-shell-mac-arm64/chrome-headless-shell`, a temporary download.
- 9 recordings were made again because a spec chip now shows its kind and state instead of `not found`; no existing assertion changed.

---

## Next step

Run `/opsx-verify`.
