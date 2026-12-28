# Apply Receipt

**Change**: `webapp-only-notifications`
**Iteration**: `1`
**Applied at**: `2026-12-28T05:18:30Z`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task and final reviews: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.change-webapp-only-notifications`
- **Worktree branch**: `webapp-only-notifications`
- **Feature branch**: `change/webapp-only-notifications` (stays at the step 0 commit `7b6bf216`; the session already ran in its worktree, so the worktree branch was created in place)
- **Base branch**: `main`

---

## Commits

- **Range**: `7b6bf216..b59a2e0c` (this receipt follows it)
- **Count**: `12`
- Nothing is pushed.

---

## Tasks

- **Completed**: `14 of 14` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Validation

Run by the parent session on `b59a2e0c`, one after another.

| Command | Result |
|---|---|
| `task check` | exit 0; unit tests 13312 pass, 4 skip, 0 fail; Rust, Go and the web build pass |
| `task e2e:technical:replay` | exit 0; 330 of 330 tests, 419 recordings replayed |
| `task e2e:journeys:replay` | exit 0; 304 of 304 tests, 405 recordings replayed |

- `task test:os` was not run.
- An earlier technical replay was stopped by the parent before it ended, to make room for the fixes of the final review; it does not count.
- Before the change, one unit test run called `osascript` 51 times (counted with a stand-in on `PATH`). No source names it now except the guard test and `scripts/design/briefs.ts`.

---

## Contract deviations

- `NotificationAdapters` (internal): the `waitingRequests` override is removed too, also from `UiAdapters` in `compose.ts`. Only the tests of the removed desktop service passed it, so it had no caller left.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | `sequential` | `7b6bf216..fc595b4c` | PASS after one fix round (the guard accepted every `::Notification`) | none |
| Task 2 | `sequential` | `18365ae8..af911924` | PASS | none |
| Task 3 | `sequential` | `14bd64eb..0015cfbb` | PASS | none |
| Task 4 | `sequential` | `0015cfbb..78b24aa4` | PASS | none |
| Final review | `sequential` | `7b6bf216..20654ea6`, fixes `0e520b99..b59a2e0c` | PASS, fixes re-reviewed PASS | none |

---

## Known limits

- The guard removes comments with a TypeScript tokenizer. A bare `/*` or `//` in Svelte markup or in a multi-line Rust string could hide a call behind it; no such place exists today.
- The guard refuses the plain word `Notification` in strings and markup too, which is stricter than the requirement.
- Task 3 also recorded entries that held a removed header text only in `goneAnchors`, among them one of `project-delete.journey.ts`, which the plan does not list.

---

## Next step

Run `/opsx-verify`.
