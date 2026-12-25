# Apply Receipt

**Change**: `surface-swallowed-errors`
**Iteration**: `2`
**Applied at**: `2026-12-25T13:42:13Z`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task and final review: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.surface-swallowed-errors`
- **Worktree branch**: `surface-swallowed-errors`
- **Feature branch**: `change/surface-swallowed-errors` (created at the step 0 commit `cab22b49`, because the session already ran in the worktree of branch `surface-swallowed-errors`)
- **Base branch**: `main`

---

## Commits

- **Range**: `cab22b49..f66a4878` (this receipt follows it)
- **Iteration 1**: `cab22b49..99036e8e`. **Iteration 2**: `9a579d6c..f66a4878`, after the first verification passed with warnings: the merge of `main` (`17fc719d`) and tests only (`3672812a`, `f66a4878`)
- **Merges of `main`**: `37d9e60d` brought #414, `17fc719d` brought #424 and #426. The second had no conflict and no new silent site

### Checks

| Check | Commit | Result |
|---|---|---|
| `task check` | `f66a4878` | exit 0: 12280 unit tests pass, 4 opt-in smoke tests skipped; Rust, Go and the web build pass |
| `task test:os` | `f66a4878` | exit 0: 35 pass, 2 skipped (other platform) |
| `task e2e:technical:replay` | `f66a4878` | exit 0: 255 of 255 |

Earlier runs that failed, all on a machine with a load average above 115 on 10 cores:

- `task check` on `7d2ad477` and on `f72f6997`: frame timeouts in the `steering` tests of `pi-acp`; the next run passed each time. This change does not touch `crates`. The tests also failed once when run alone. Tracked in #314.
- The first browser replay: the dev server was not up within 60 s, so no test ran.

---

## Tasks

- **Completed**: `29 of 29` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

---

## Contract deviations

All internal; the entries in plan.md are updated.

- `missing-path.ts` (session-pool): also exports `unlessMissing`, shared by `realpath`, `lstat` and `stat`.
- `check.ts` (session-pool): exports `failedUnexpectedly` instead of `NOT_STARTED`, so both callers log the same entry.
- `bindSessions`: takes `logger` from `AppAdapters` and passes it to the sandbox.
- `fs-util.ts` (skills): also exports `whenMissing`, shared by four callers.
- `openStdio` (mcp-library): takes the logger, for `killProcess`.
- `isAbsent` (repo-git): `isMissing(path)` of #414, renamed because `isMissing(error)` exists.
- `holdsMergedWork` (repo-git): takes a logger, for the folder that stays behind.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `surface-swallowed-errors--task-1` | `cab22b49..114df8ba` | PASS | `bd1f134a` |
| 2 | `surface-swallowed-errors--task-2` | `cab22b49..8e67c846` | PASS | `f11feaad` |
| 3 | `surface-swallowed-errors--task-3` | `cab22b49..740d7ae0` | PASS | `2df11f5a` |
| 4 | `surface-swallowed-errors--task-4` | `c6c9775a..0d354a0f` | PASS, 2 minors fixed | `b8a87ed5` |
| 5 | `surface-swallowed-errors--task-5` | `cab22b49..db21ca50` | PASS after 1 fix round | `164177d1` |
| 6 | `surface-swallowed-errors--task-6` | `cab22b49..84aa8ece` | PASS, 2 minors fixed | `180cbb5a` |
| 7 | `surface-swallowed-errors--task-7` | `123e2c04..a5acab86` | PASS | `0852c6bb` |
| 8 | `surface-swallowed-errors--task-8` | `cab22b49..3e5e6886` | PASS after 1 fix round | `e9831dd5` |
| 9 | `surface-swallowed-errors--task-9` | `cab22b49..018ab906` | PASS | `37c6c67e` |
| 10 | `sequential` | `fdd483bc..a144cc81`, with the merge of `main` | the merge and its follow-ups found correct; the one finding became Task 11 | none |
| 11 | `sequential` | `927073ca..99036e8e` | both findings fixed in 2 rounds; the last review asked for one more change, see the first ruling | none |

Final whole-branch review of `cab22b49..a144cc81`: PASS with 4 minors. One needed code (`b5e91a6f`), and its re-review ended with PASS for the branch. Task 11 came later and has only its own reviews.

Iteration 2 (`17fc719d..f66a4878`): the first review asked for five changes to the new tests, which could hang or leave a process on a busy machine; PASS after one round.

---

## Rulings

- Task 11: a caught value that is not an `Error` is thrown as it was caught. The first review asked for this. The last one noted that the outbox would then store the text of such a value. Kept: none of the 69 `throw` and `Promise.reject` sites checked in `shipping`, `forge`, `store` and the composition creates one, and the message of an unexpected `Error` is stored in the same way since #414. Cost if wrong: the text of an odd value in `last_error`.
- A commit of Task 8 landed on this branch before its review (`36a7d196`). It was reverted (`35770c31`) and not reset, because two merges sat on top. Cost if wrong: two extra commits.
- `main` was merged and not rebased, so the reviewed commits keep their ids. Cost if wrong: one merge commit.
- Task 2: the warning of the advisor is outside the `try`, because the file logger never throws. Cost if wrong: the advisor rejects when a logger throws.

---

## Findings not fixed

| Finding | Where it goes |
|---|---|
| No lint rule stops a new no-op handler | #416 |
| 33 calls ignore a `Result` | #417 |
| Four older clean-ups lose the cause: `session-runtime.ts`, `shutdown.ts`, `sdk-probe.ts`, `materialiser.ts` | #420 |
| 11 older log entries hold an error message | #421 |
| Five older scenarios are asserted only in part | #322 |
| Three browser check files failed once each on a busy machine | #307 |
| An unreadable tea configuration gives no logins and no log | No issue yet; proposed in verify.md |
| "Server that never answers" gives the child 1 s to disappear | No issue; older test, needs a lag of more than 1 s. Add a last look if it ever fails |
| A reused session drops the warnings of skills it could not link | #425 |
| Seven `catch` blocks still rely on a comment; three copies of the "missing" rule | #282 |
| The same git warning can appear several times per launch | No issue; look again when the log is noisy |
| A failed disposal can be printed twice when a signal arrives during a failing start | No issue; harmless, look again if it confuses someone |
| `closeAfterFailure` rejects for an error value that cannot become a string | No issue; no code creates one |
| `failureStatus` in `request.ts` reads `error.status` outside `bestEffort` | No issue; older code, needs a getter that throws |
| The test helper of the advisor cannot tell the list's rules answer from its own | No issue; both come from the same function |

---

## Next step

Run `/opsx-verify`.
