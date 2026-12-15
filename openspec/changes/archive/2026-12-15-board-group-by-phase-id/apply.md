# Apply Receipt

**Change**: `board-group-by-phase-id`
**Iteration**: `2`
**Applied at**: `2026-12-15T09:32Z`
**Executor**: `subagent-driven-development` (implementer: superspec.implementer; task and final review: superspec.task-reviewer)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.board-group-by-phase-id`
- **Worktree branch**: `board-group-by-phase-id`
- **Feature branch**: `ui-board`
- **Base branch**: `main`

---

## Commits

- **Range**: `e823533c..<this receipt commit>` (iteration 1 through `5c1da054` incl. verify receipt; iteration 2: `b13bd314` plus this receipt)
- **Count**: `8`

---

## Tasks

- **Completed**: `6 of 6` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

none

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | sequential | `e823533c..6c3886dc` | approve with notes (4 minor, deferred) | n/a (sequential) |
| Task 2 | sequential | `a68c62ab..1dcfeca4` | approve (3 minor, deferred) | n/a (sequential) |

Final whole-branch review over `e823533c..ae5d916b`: approve with notes, no must-fix findings.

Validation: `bun run check` exit 0 (implementer); full `bun run test:journeys:replay` exit 0, 20 files, 120 tests passed (parent-run with Chrome for Testing 159.0.8154.59). The new journey has no `agent.act` step, so it adds no `.e2e/cache/` entries.

Iteration 2 (user-approved follow-up after verify PASS): `b13bd314` documents the `order` precondition of `changeGroups` (doc only; format, lint, `bun test tests/web/board` 67 pass). The packs read cost is tracked as debt in ttdua/livespec#206. Remaining minors are accepted as is.

Notes (iteration 1): deferred minors are listed in the final review (a `changeGroups` precondition doc note, `phaseLabel("-")` fallback, an O(groups×rows) filter, and duplicated pack-list fixtures in two tests). At archive, reword the `ui-board` Purpose line from "the phase kinds" to the phase ids of the pinned flow (design Risks).

---

## Next step

Run `/opsx-verify`.
