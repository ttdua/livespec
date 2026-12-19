# Apply Receipt

**Change**: `ui-board-read-cost`
**Iteration**: `2`
**Applied at**: `2026-12-19 16:31`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task and final review: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.ui-board-read-cost`
- **Worktree branch**: `ui-board-read-cost`
- **Feature branch**: `ui-board-read-cost` (the session already ran in a Worktrunk worktree on this branch, so the worktree branch and the feature branch are the same; finalize has no separate merge step and pushes this branch for the PR)
- **Base branch**: `main`

---

## Commits

- **Range**: `5d2e14dd..<receipt commit>` (iteration 1 `5d2e14dd..8db41f99`, iteration 2 fix wave `ee47db49` plus this receipt; `5d2e14dd` is the step 0 artifact commit)
- **Count**: `8`

---

## Tasks

- **Completed**: `12 of 12` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `PacksService.flows` (internal detail of a public signature, signature unchanged): it is traced with `tracer.span("packs.flows", …, { "pack.versions": n })`, not `traced(...)`, because `traced` wraps reads that return a `Result` and `flows` returns a plain array, like `list`. Recorded in plan.md Contracts.

Out-of-brief edit (not a contract change): `tests/web/composition/compose.test.ts` limits the "before the reviews migrations" fixture to Shapings migrations older than `202612310000`. The new migration sorts after the reviews tables, so this was required.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | `sequential` (on `ui-board-read-cost`, alongside lane 2) | `5d2e14dd..765b160d` | spec ✅, quality approved (2 minors deferred) | — (direct commit) |
| Task 2 | `ui-board-read-cost--task-2` | `5d2e14dd..615741ae` | spec ✅, quality approved (3 minors deferred) | `c73402c1` |
| Task 3 | `sequential` | `7320c326..5d31b9ba` | spec ✅, quality approved (3 minors optional) | — (direct commit) |

Final whole-branch review (`9d5f3967..0c4f401b`): ready to merge, no fix wave; every deferred minor triaged as fine to leave.

Validation: `bun run check` exit 0 (7707 pass, 0 fail) after Task 3. `bun run test:journeys:replay` 26 files, 171/171 pass, 218 replayed (`CHROME_HEADLESS_SHELL_PATH` = Chrome for Testing 159.0.8154.59).

---

## Iteration 2

Fix wave for the deferred minors of iteration 1. The user chose to fix them in this change, not in a new issue. One commit, `ee47db49`:
- The in-memory `PackRepository.flows` dedupes ids like SQLite does. A new contract test covers duplicate ids.
- A new SQLite test checks that `flows([])` makes no query. It is regression-checked: it fails with the guard removed.
- `board.service.ts`: the chained read is extracted into `readChangesWithFlows`, a pure refactor.
- The `clearBoardData` doc comment is re-wrapped.
- Not applied: the approval write still uses the local `outcome`, not `decision.value`. `decideApproved` stores the same object (`approval.ts:41`), so narrowing would add code with no behaviour change.

Scoped re-review: approved, no Critical or Important findings.

Validation:
- `bun run check`: 7709 pass, 1 fail at `test`. The failure is the flaky `createAcpProbe` test in `packages/model-pools`, a package this change does not touch. It passes 3/3 when run alone.
- `bun run build`: exit 0, parent run.

---

## Next step

Run `/opsx-verify`.
