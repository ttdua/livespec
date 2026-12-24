# Apply Receipt

**Change**: `finish-after-finding-closed`
**Iteration**: `1`
**Applied at**: `2026-12-24T12:55:17Z`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task and final review: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.finish-after-finding-closed`
- **Worktree branch**: `finish-after-finding-closed`
- **Feature branch**: `change/finish-after-finding-closed`
- **Base branch**: `main`

---

## Commits

- **Range**: `962090f2..10d601fa` (this receipt follows it)
- **Count**: `10`, lane merges included
- `task check` on `f9e2aa6d`: exit 0, 9600 unit tests pass, 4 skipped (opt-in smoke tests with real agents), 0 fail. Only `tasks.md` changed after it.
- Final whole-branch review of the range: PASS.

---

## Tasks

- **Completed**: `10 of 10` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

---

## Contract deviations

none

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `finish-after-finding-closed--task-1` | `962090f2..0c1ccfd4` | PASS (a first review was INCOMPLETE: it had not opened the diff) | `cf1ddee5` |
| 2 | `finish-after-finding-closed--task-2` | `962090f2..3b506fcb` | PASS | `f21ef59d` |
| 3 | `sequential` | `1d6ae091..f9e2aa6d` | PASS after 1 fix round | none |

---

## Notes for verify

- Plan change during apply: step 2 of Task 3 closed the finding before the commit; the spec has the commit first. The plan and the test now follow the spec.
- Added to Task 3 from the review of Task 2: a test that open findings of another unit's own review do not count.
- Not fixed: the message of `unit-not-running` (`packages/units/src/domain/evidence.ts`) still says "the unit has no start receipt", while the spec now says "without an open round". The code and the behaviour are correct, and the message predates this change. No issue tracks it yet.
- The main spec still says that closing a finding makes the unit `done` ("Worktree of a unit being fixed"). The delta removes that sentence; check it after the sync.

---

## Next step

Run `/opsx-verify`.
