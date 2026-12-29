# Apply Receipt

**Change**: `webapp-only-notifications`
**Iteration**: `2`
**Applied at**: `2026-12-28T09:18:47Z`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task and final reviews: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.change-webapp-only-notifications`
- **Worktree branch**: `webapp-only-notifications`
- **Feature branch**: `change/webapp-only-notifications` (stays at the step 0 commit `7b6bf216`; the session already ran in its worktree, so the worktree branch was created in place)
- **Base branch**: `main`

---

## Commits

- **Range**: `7b6bf216..e59c1763` (this receipt follows it)
- **Count**: `17`
- **Iteration 1**: `7b6bf216..b59a2e0c`. **Iteration 2**: `208dc2f5..e59c1763`, tests only: warning W1 of the first verification, fixed by decision of the owner
- Nothing is pushed.

---

## Tasks

- **Completed**: `14 of 14` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Validation

Run by the parent session on `e59c1763`, one after another. Iteration 1 gave the same numbers on `b59a2e0c`.

| Command | Result |
|---|---|
| `task check` | exit 0; unit tests 13312 pass, 4 skip, 0 fail; Rust, Go and the web build pass |
| `task test:os` | exit 0; 35 pass, 2 skip, 0 fail |
| `task e2e:technical:replay` | exit 0; 330 of 330 tests, 419 recordings replayed |
| `task e2e:journeys:replay` | exit 0; 304 of 304 tests, 405 recordings replayed |

- Two runs were stopped by the parent before they ended, to make room for fixes: a technical replay in iteration 1 and a `task check` in iteration 2. They do not count.
- Before the change, one unit test run called `osascript` 51 times (counted with a stand-in on `PATH`). No source names it now except the guard test and `scripts/design/briefs.ts`.

---

## Contract deviations

- `NotificationAdapters` (internal): the `waitingRequests` override is removed too, also from `UiAdapters` in `compose.ts`. Only the tests of the removed desktop service passed it, so it had no caller left.
- `notificationCalls` (internal, local to the guard test): takes the path of the file as well, `(path, source) => string[]`, because comments are found by file type (iteration 2, W1).

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | `sequential` | `7b6bf216..fc595b4c` | PASS after one fix round (the guard accepted every `::Notification`) | none |
| Task 2 | `sequential` | `18365ae8..af911924` | PASS | none |
| Task 3 | `sequential` | `14bd64eb..0015cfbb` | PASS | none |
| Task 4 | `sequential` | `0015cfbb..78b24aa4` | PASS | none |
| Final review | `sequential` | `7b6bf216..20654ea6`, fixes `0e520b99..b59a2e0c` | PASS, fixes re-reviewed PASS | none |
| Iteration 2, W1 | `sequential` | `208dc2f5..e59c1763` | PASS on `208dc2f5..b936e723`; `e59c1763` adds the two test cases the review asked for and was read by the parent | none |

---

## Known limits

- `tests/repo/comment-ranges.ts` holds a copy of the Rust literal and comment rules of `scripts/lint/rust-attributes.ts`, which does not export them; iteration 2 was approved for test code only. Share them at the next change of that script.
- In TypeScript, `scanSource` reads a regex literal right after `)` as a division, so `/\/*/` there could open a false comment. This was found by reading, not reproduced, and is older than this change.
- The guard refuses the plain word `Notification` in strings and markup too, which is stricter than the requirement.
- Task 3 also recorded entries that held a removed header text only in `goneAnchors`, among them one of `project-delete.journey.ts`, which the plan does not list.

---

## Next step

Run `/opsx-verify`.
