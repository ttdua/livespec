# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `sqlite-store`
**Iteration**: `1`
**Applied at**: `2026-12-07 10:14`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, task and whole-branch reviewer `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.sqlite-store`
- **Worktree branch**: `sqlite-store`
- **Feature branch**: `change/sqlite-store`
- **Base branch**: `main`

---

## Commits

- **Range**: `bd28efb..20b49f3` (implementation, tasks.md ticks and the final-review fix; this receipt is committed on top)
- **Count**: `18`

---

## Tasks

- **Completed**: `18 of 18` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

none. Internal additions that do not change a `public` contract: `src/test-store.ts` (`createTestStoreIn(baseDir, modules)`, so the leak test uses a private directory), and a generation counter in `DispatchLoop` (final-review fix).

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `bd28efb..af9feb2` | Approved after fix round 1 | n/a |
| 2 | sequential | `5be0a35..39c2504` | Approved | n/a |
| 3 | sequential | `1c2cb70..edde88f` | Approved | n/a |
| 4 | sequential | `6dd32f3..3c139dc` | Approved after fix round 1 | n/a |
| 5 | sequential | `1489865..5a8d867` | Approved | n/a |
| 6 | sequential | `c262d91..d3795fb` | Approved | n/a |
| 7 | sequential | `0bf35f8..b5ac344` | Approved after fix round 1 | n/a |
| final fix | sequential | `6183ba8..20b49f3` | whole-branch review "With fixes" → re-review Approved | n/a |

Gate evidence: `bun run check` exit 0, 79 tests pass across 21 files; `dispatch-loop.test.ts` 11/11 on three consecutive runs.

Parked with rulings (final review, Minor): `#inFlight` stays set if `#execute` rejects because an injected `onError`/scheduler/clock throws; `wake()` during `start()`'s pending recover may run due effects before recovery finishes.

---

## Next step

Run `/opsx-verify`.
