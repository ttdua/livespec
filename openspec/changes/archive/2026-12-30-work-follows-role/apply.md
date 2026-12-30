# Apply Receipt

**Change**: `work-follows-role`
**Iteration**: `1`
**Applied at**: `2026-12-30 09:30`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task and final review: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.work-follows-role`
- **Worktree branch**: `work-follows-role`
- **Feature branch**: `change/work-follows-role`, created at step 0 on the artifact commit `25d9b1db`, because the session already ran in a worktree on branch `work-follows-role`
- **Base branch**: `main` (`e9d9e46e`; no newer commit on `origin/main` at the final review)

---

## Commits

- **Range**: `25d9b1db..0809b2ba` (this receipt follows it)
- **Count**: `48`, lane merges included
- Nothing is pushed.

---

## Tasks

- **Completed**: `41 of 41` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

---

## Checks

| Check | Commit | Result |
|---|---|---|
| `task test:unit -- packages tests/web tests/repo` | `5b158b12` | 13557 pass, 0 fail |
| `task lint:types`, `task lint:ts` | `5b158b12` | clean |
| `task check` | `fe835932` | exit 0; 13555 pass, 4 skip (opt-in agent smoke tests) |
| `task test:os` | `fe835932` | exit 0; 35 pass, 2 skip |
| `task e2e:journeys:replay` | `fe835932` | 304 of 304 |
| `task e2e:technical:replay` | `fcdc9323` | 330 of 330 |

- A technical replay on `fe835932` had 2 timeouts in `requests-answer.check.ts`. They fall into a sleep of the machine (`pmset`: 08:02 to 08:16). The run in the table was made under `caffeinate`.
- After these commits only `fit-task.ts` (one word), tests, docs and OpenSpec files changed. No cache was recorded.

---

## Reproduced defects

- **#388**, on `25d9b1db`: after a restart during the agent start, `Interrupt` answered ok, the change still stored the failed `session-1`, and `session-2` (generation 2) kept running. Now a passing test in `tests/web/composition/main-session-start.test.ts`.
- **#371**, on `a05257f7`: with a turn running on a queued note, the task of round 5 went out without a change of the effort. It is a race; when the loop came first, the effort was set in time.

---

## Contract deviations

**Public, decided by the user (2026-12-30)**
- `InputListScope` (`@livespec/inputs`): new variant `{ sessionIds }`. `held` has to see unread Inputs of earlier main sessions in one query. It was written before the decision and merged after it.
- `handoffKey`, `findingOfHandoffKey`, `HeldHandoffs` (`@livespec/reviews`): new exports, so that the key format is written once.
- `ChangesService.continueMainSessions` keeps its signature: no stop signal.

**Public, missing from the plan and found by the final review; confirmed by the user (2026-12-30)**
- `decideSessionOpened` (`@livespec/changes`) lost its `session` parameter, because the change keeps no id.
- `InputRepository` (`@livespec/inputs`): new `listBySessions`, and an optional `keep` of `transfer`.
- `decideRevise` and `decideReply` (`@livespec/requests`) are exported; the plan listed them as not public.

**Internal**
- `Delivered` also gains `work-closed`: a change that closed meanwhile halts the build at once.
- `implementerTask` became `taskContent` and `renderImplementerTask`.
- `MainSessionRequest` takes the change id only.
- `bindReviews` takes `late`; the reviews deps hold the pool and the main sessions, so that a running start step can brief during disposal.

**Spec changes made during apply**
- `scout-results`, "Scout session closed after submit": a scout whose survey ended is closed at the next start, not resumed. It follows from the approved rule about closed work.
- `fix-loop`, "Implementer task": phase sections are cut after the failure output and before the files, the `Verify` command and the requirements.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `work-follows-role--task-1` | `25d9b1db..fc4f7929` | PASS | `c175910d` |
| 2 | `work-follows-role--task-2` | `25d9b1db..ff8acd8d` | PASS | `8c68d0e1` |
| 3 | `work-follows-role--task-3` | `25d9b1db..3eb89b62` | PASS | `e865f448` |
| 4 | `work-follows-role--task-4` | `9619e746..11494e6a` | PASS | `6ae03262` |
| 5 | `work-follows-role--task-5` | `07c64c09..10b6b174` | PASS after 1 fix round | `f1cebb92` |
| 6 | `work-follows-role--task-6` | `09e5a635..e0729162` | PASS after 1 fix round | `892d833b` |
| 7 | `work-follows-role--task-7` | `a05257f7..7cac9192` | PASS after 1 fix round | `c4ccf59a` |
| 8 | `work-follows-role--task-8` | `a05257f7..39f06cf9` | PASS after 1 fix round | `941ec18e` |
| 9 | `work-follows-role--task-9` | `a05257f7..46bf8088` | PASS after 1 fix round and an integration | `4c84474f` |
| 10 | `work-follows-role--task-10` | `a05257f7..37bead20` | PASS | `300076f5` |
| 11 | `work-follows-role--task-11` | `25d9b1db..0d843a4e` | PASS after 1 fix round | `9ce028ff` |
| 12 | `work-follows-role--task-12` | `21ee21aa..fcdc9323` | PASS after 1 fix round | `ab98480d` |
| Final review | sequential | `25d9b1db..2385e3f4`, fixes to `5b158b12` | PASS, then PASS after one fix wave | n/a |

- Task 9 conflicted with task 7 in `wire-reviews.ts`. The lane was kept instead of redone; the resolution was reviewed on its own.
- The first package of the final review lacked `packages/*/src`; the review was completed over the full sources.

---

## Known limitations

- Tests ran with scripted agents only; no real agent was driven through a restart.
- A finding can miss a successor when another briefing writes its context while the replaced session is still alive and then reads the handoff. The next replacement repairs it.
- A stop of the app between storing a successor and its handoff loses the handoff `signal` and the `session-replaced` row. Inputs and briefing are kept.
- A briefing that read the change just before a phase move can enqueue the older phase entry after the newer one.
- A session replaced between the last read of the holder and the transaction can still revise or reply once.
- Two store failures in a row can leave a session `pending` until the next start.
- Closing the app waits for the running start step, which finishes all remaining changes first (decided by the user).
- Several tests of tasks 6, 7, 9 and 12 were written after the code; most were then checked by breaking the behaviour. The reports of tasks 7 and 9 named exceptions.
- Outside this change: `timeoutAt` in `tests/repo/determinism-scan.ts` misses a timeout followed by a trailing comma.

---

## Incident

The implementer of task 4 ran `rm -f /tmp/t4_*` without listing the files first. Other sessions use that prefix, so some of their temporary files may be gone; which ones is not known. The repository was not affected. Later lanes used a temporary directory of their own.

---

## Next step

Run `/opsx-verify`.
