# Apply Receipt

**Change**: `references-doc-items`
**Iteration**: `1`
**Applied at**: `2026-12-24T16:34:10Z`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`; task, fix and whole-branch reviews `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.references-doc-items`
- **Worktree branch**: `references-doc-items`
- **Feature branch**: `change/references-doc-items` (created at the scaffold commit `668ae7ba`, because the session already ran in a worktree on the change-named branch)
- **Base branch**: `main` (branched from `b16474c6`)

---

## Commits

- **Range**: `668ae7ba..65647ed3` (this receipt follows it)
- **Count**: `14`, lane merges included
- On the tree of `376c80ba`: `task check` exit 0 (9667 unit tests pass, 0 fail) and `task e2e` exit 0 (technical 170/170, journeys 180/180). After it came only `tasks.md` and one line of `packages/durable-docs/README.md`.
- Final whole-branch review of `668ae7ba..376c80ba`: PASS, no critical or major finding.

---

## Tasks

- **Completed**: `15 of 15` checkboxes in tasks.md flipped to `- [x]`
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

---

## Rulings

- The client import guard of the web tests (`tests/web/support/client-imports.ts`) allows exactly `@livespec/durable-docs/references`, pinned by a test. Design D4 needs it and the entry has no runtime import. The file was not in the plan's list for Task 4.
- The composer hook that passes the item version has no unit test; the journey "Prefilled spec chip is current" covers it and was seen to fail without the version.

---

## Findings not fixed here

| Finding | Why not here | When |
|---|---|---|
| A review finding located at a spec item cannot be closed `fixed` before the merge: the fix check compares index versions, and drafts are not indexed | Indexing only living docs is an approved decision, and nothing calls `submitFindings` in production yet | Before #40 connects `submit_findings` and `close_findings`; proposed as a part of #40, not recorded there yet |
| Journeys "Choose a requirement" and "Choose a scenario" would pass if the picker inserted plain text | `insertChip` has unit tests and the scenario chip journey clicks the sent chip | At the next recording of `chat-spec-items.journey.ts` |
| A merge reads a capability's history once per requirement event | The results are correct and no production flow writes docs yet | When #40 or #48 brings real writers and a merge is measured slow |
| The client import guard scans `features/specs` only | It was so before this change | #268 |

---

## Notes for verify

- `origin/main` moved to `7f27f3f9` (#391). A trial merge conflicts in `apps/web/src/lib/features/references/domain/reference-of.ts` and `tests/web/references/reference-of.test.ts`: keep both sides, the `shaping` kind of main and the version parameter of this change. Recordings of spec and Shaping chips must be replayed after the merge.
- The browser tests need Chrome for Testing 159.0.8154.59. This run used `CHROME_HEADLESS_SHELL_PATH=/tmp/chs-159.s1AkJv/x/chrome-headless-shell-mac-arm64/chrome-headless-shell`, a temporary download.
- 9 recordings were made again because a spec chip now shows its kind and state instead of `not found`; no existing assertion changed.

---

## Next step

Run `/opsx-verify`.
