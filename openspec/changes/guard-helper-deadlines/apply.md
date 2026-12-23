# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `guard-helper-deadlines`
**Iteration**: `1`
**Applied at**: `2026-12-23T02:59Z`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task and final reviewer: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.bug-issue-292`
- **Worktree branch**: `bug/issue-292` (no branch `guard-helper-deadlines` exists; see the Workspace constraint in plan.md)
- **Feature branch**: `bug/issue-292`
- **Base branch**: `main`

---

## Commits

- **Range**: `3c5fae25..81f5ae66` (before this receipt commit)
- **Count**: `7`

---

## Tasks

- **Completed**: `7 of 7` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- none

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1, Steps 1 to 8 | `sequential` | `2a2c84aa..b72453ba` | pass, minor findings only | n/a (on branch) |
| Task 1, Step 9 | `sequential` | `1815d4eb..45db4edb` | approve | n/a (on branch) |

Final whole-branch review over `3c5fae25..9ce30af1`: approve with notes. Its one finding to fix before merge became Step 9 and task 1.7, added with the user's approval; the re-review over `9ce30af1..45db4edb` approved it.

## Validation evidence

- Scan from the base commit: 2 of the 4 new unit tests fail; with the new scan all 4 pass.
- `acp-probe.test.ts` from the base commit: R6 fails and names its five `failure(…)` lines; the new file passes.
- Garbage line 1 s late: the test passes.
- Late response test with an 80 ms stall: `unavailable` before the fix, passes after it.
- After Step 9: `task lint` exit 0; `task test` exit 0 (unit tests: 8095 pass, 0 fail, 4 skip).

## Rulings

- The code written before the change was kept and checked against the base commit instead of being rewritten (approved in brainstorm.md). Cost if wrong: one task redone.
- Apply ran in the existing worktree (approved in plan.md). Cost if wrong: finalize steps done by hand.
- The late response test was fixed here (chosen by the user). Cost if wrong: one test edit to revert.

## Deferred findings

None of these has a tracking issue yet. Proposed issue: "R6 scan: known edge cases", with a unit test per case as acceptance.

- R6 does not see a helper called after a spread (`...helper(x, 500)`), miscounts a template chunk that is exactly a comma or bracket, and keeps only the last of two helpers with the same name. Not fixed: no such code exists today. Trigger: the next change to R6, or a wrong finding.
- `listItems` changes `depth` inside a condition. Not fixed: readability only. Do it with the item above.
- The scan tokenizes a file twice, and may return lines out of order. Not fixed: `reconcile` ignores order and the cost is small. Trigger: the guard becomes slow.
- The allow-list entry for the refused key can be avoided by passing `undefined` for the deadline. Not fixed: its reason is correct. Trigger: the next edit of that test.

---

## Next step

Run `/opsx-verify`.
