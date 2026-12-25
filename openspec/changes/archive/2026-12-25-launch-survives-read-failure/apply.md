# Apply Receipt

**Change**: `launch-survives-read-failure`
**Iteration**: `1`
**Applied at**: `2026-12-25 14:53`
**Executor**: `subagent-driven-development` (`superspec.implementer`, `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.launch-survives-read-failure`
- **Worktree branch**: `launch-survives-read-failure`
- **Feature branch**: `launch-survives-read-failure` (the session already ran in the change's own worktree, so both branches are the same)
- **Base branch**: `main`

---

## Commits

- **Range**: `e9d8a893..e64dac3d` (this receipt is committed after it)
- **Count**: `1`

---

## Tasks

- **Completed**: `3 of 3` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

none

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | sequential | `e9d8a893..e64dac3d` | Approved | none |

The final whole-branch review covered `4e23d4d4..e64dac3d`: Approved.

---

## Checks

| Check | Commit | Result |
|---|---|---|
| `failed-attempt.test.ts` before the code change | `e9d8a893` plus the tests | 7 fail, 2 pass, as planned |
| `failed-attempt.test.ts` | `e64dac3d` | 9 pass, 0 fail |
| `bun test packages/session-pool` | `e64dac3d` | 1113 pass, 0 fail |
| `task check` | `e64dac3d` | exit 0, 10844 pass, 0 fail |

`task test:os` and the browser replays were not run; verify decides on them.

---

## Review findings not fixed

| Finding | Outcome |
|---|---|
| The slot is freed when recording a delivery fails after the agent took the Input | Existing behaviour; added to #418 |
| A sent effort that cannot be stored differs from the stored one | Existing behaviour; added to #418 |
| Slot methods taken without `bind` in one test | Not changed: the slot ledger is a closure without `this`, and lint accepts it |
| The attempt count in "Lasting failure is tried once per run" could drift | Not a fault: `openOk` starts its run before it returns, and `schedulerPass` waits for that run to end |
| `"no-free-slot" as const` in a test | Not changed: the other tests of the package write it the same way |

---

## Next step

Run `/opsx-verify`.
