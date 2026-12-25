# Apply Receipt

**Change**: `reviews-store-access`
**Iteration**: `1`
**Applied at**: `2026-12-25 16:42`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`; task and final review `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.reviews-store-access`
- **Worktree branch**: `reviews-store-access`
- **Feature branch**: `change/reviews-store-access` (created at the step 0 commit `9bfc3d5e`, because the session already ran in the worktree of branch `reviews-store-access`)
- **Base branch**: `main`

---

## Commits

- **Range**: `9bfc3d5e..1712fc5e` (this receipt follows it)
- **Count**: `12`, lane merges included
- **Merge of `main`**: `b56d1d95` brings in #415 and #414 before the code review gate. One conflict, in the R3 row of `30-platform.md` §7: both texts are kept. The change's own diff is `git diff origin/main...HEAD`

---

## Tasks

- **Completed**: `12 of 13` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `5.1`: `task check` has not passed in one run on the final commit

---

## Validation

`task check` passed on `61643a7d` (exit 0; 10862 unit tests pass, 4 skip). After it only two test files and `tasks.md` changed. On the final commit `1712fc5e` the machine was busy with other work (load average 150 to 370 on 10 cores):

| Run | Result |
|---|---|
| `task check`, runs 1 and 2 | exit 201; 1 unit test failed: "Restart delivers unread Inputs once" (`tests/web/session-pool-acceptance.test.ts`) |
| `task check`, run 3 | exit 201; `steer_refused_by_pi` and `steer_running_turn_is_injected` (`crates/pi-acp`) failed |
| `lint`, `test:rust`, `test:go`, `build:web`, one by one | exit 0 |
| `task test:unit` | exit 201; 1 test failed: "a relative folder is the one of the checkout the command runs in" (`packages/repo-git`), after 30 s |
| `task test:unit` with 2 workers | aborted, no result |
| The two failing unit test files with all tests of this change | 461 pass, 0 fail |

This branch changes nothing under `crates`, `packages/session-pool` or `packages/repo-git`. "Restart delivers unread Inputs once" also failed 2 of 120 runs on `9bfc3d5e`, before any code of this change; it is tracked in #327. The Rust tests are tracked in #314.

Not run: `task test:os`, `task e2e`.

---

## Contract deviations

none

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `reviews-store-access--task-1` | `9bfc3d5e..08b5008c` | approved | `05b4d221` |
| 2 | `sequential` | `627f7515..1d36d965` | approved, 3 minors fixed in task 3 | none |
| 3 | `sequential` | `7c4b8bef..6fc5080b` | approved, 2 minors fixed | none |
| 4 | `reviews-store-access--task-4` | `9bfc3d5e..e073ce15` | approved | `b589cc4c` |
| 5 | `sequential` | none | no code; gate still open | none |

Final review of `9bfc3d5e..09df2058`: no Critical, ready for verify. Its test gap was fixed in `1712fc5e` and re-reviewed as addressed.

---

## Rulings

- Task 4 has no RED step; each assertion was shown to fail with a wrong expected value. Cost if wrong: one weak assertion.
- Task 5 is run by the parent. Cost if wrong: none.
- `contextDelivered` no longer checks that the change exists, as design D7 decides. Cost if wrong: a handoff Input for a deleted change.
- Three minors of the task 2 review were fixed in task 3. Cost if wrong: one extra test commit.
- The handoff Input stays after commit: it is a non-goal, and the living spec says a failed enqueue is logged. Cost if wrong: after a crash a finding does not reach the session of a running change.

---

## Open findings, tracked

- `packages/reviews/src/server/handoff.ts`: the handoff Input is written after commit, against R3 and R4 of `30-platform.md` §7. Existed before. Tracked in #422.
- An orphaned decision request that was already answered keeps its finding `decision-pending` until a restart. Tracked in #419.
- `review-requests.ts` and `unit-requests.ts` repeat how an opened request is mapped to an error. Tracked in #423, for when a third opener appears.
- The baseline failure rate of "Restart delivers unread Inputs once". Recorded in #327.

Dropped: four test-only minors (span read by position, resolver checked by throwing, a helper comment, the fake not restoring when the commit itself fails).

---

## Next step

Verified, see `verify.md`; finalize is at the code review gate. 5.1 stays open until `task check` passes in one run.
