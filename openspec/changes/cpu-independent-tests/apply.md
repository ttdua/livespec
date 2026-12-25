# Apply Receipt

**Change**: `cpu-independent-tests`
**Iteration**: `1`
**Applied at**: `2026-12-26T03:11:05+0700`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`; task and final review `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.cpu-independent-tests`
- **Worktree branch**: `cpu-independent-tests`
- **Feature branch**: `change/cpu-independent-tests` (created at the step 0 commit `a8cfdcc0`, because the session already ran in the worktree of branch `cpu-independent-tests`)
- **Base branch**: `main` (at `f0716a9a`; the branch was fast-forwarded to it before step 0)

---

## Commits

- **Range**: `a8cfdcc0..376961f0` (the commit of this receipt follows)
- **Count**: `15`, lane merges included
- **Final review** of `a8cfdcc0..97280f02`: no blocking finding, five minor ones. Fixed in `eb667979` and `376961f0`, and in `design.md` and `plan.md` with this receipt. The re-review of `eb667979` found two untrue header lines; `376961f0` corrects them (comment only, checked by the parent, not reviewed again).

---

## Tasks

- **Completed**: `10 of 11` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `5.3`: `task check` has not passed on the final commit

---

## Validation

| Run | Commit | Load average | Result |
|---|---|---|---|
| Series 1, unit run 1 | `f2782ffa` | 103 | 12329 pass |
| Series 1, unit run 2 | `f2782ffa` | 173 | **1 fail**: "Restart delivers unread Inputs once" |
| Series 2, unit runs 1 to 3 | `f2782ffa` | 151, 203, 199 | 12329 pass, 0 fail, each |
| Series 2, web type check, 20 runs | `f2782ffa` | 146 at the end | 20 pass, 4.4 to 9.2 s |
| `task check` | `f2782ffa` | 155 to 199 | exit 0 in 467 s |
| `task check` | `376961f0` | 68 to 70 | **exit 201**: Rust `recorded_exchange_matches_pi_acp`, 30 s frame timeout |
| `task check` | `376961f0` | 55 to 69 | **exit 201**: "discovers, edits and limits slots against a fake ACP agent" |

Both series had 20 CPU jobs beside them. Between `f2782ffa` and `376961f0` only a comment, the file pattern of rule R14 and `tasks.md` changed. The diff adds no line with a timeout or a retry, and changes no production code, dependency or `Taskfile.yml`.

The three failures are in tests this branch does not change:

- **"Restart delivers unread Inputs once"** (`tests/web/session-pool-acceptance.test.ts`, #327): the test reads what was sent 100 ms after the first prompt, but under load the held Inputs come in the second prompt. In 480 more runs under load 10 were late, all by at most 156 ms more, and no Input was lost.
- **"discovers, edits and limits slots against a fake ACP agent"** (`packages/model-pools/tests/server/model-pools.e2e.test.ts`): stopped after 10.2 s, and the test gives the agent check a wall-clock limit of 10 s (`probeTimeoutMs`), so that limit is the likely cause. The error code was not recorded. It passed 25 of 25 times alone in 0.4 to 1.6 s. No issue names this test.
- **`recorded_exchange_matches_pi_acp`** (#314): known, cause not established.

---

## Contract deviations

All are internal.

- `cargoRuns`, `writeThenExec`: signatures as planned, wider input. An argument list counts as any argument of a call, and `cargo`, `chmod` or a script path also as the program of a spawn or exec call. Reason: the task review showed that `run(dir, ["cargo", ...])` and `execFileSync("cargo", ...)` were missed, which the spec refuses.
- `callsCargo`: also sees `/usr/bin/cargo` and `"cargo"`. Same reason.
- `enclosingOpen` (`tests/repo/determinism-scan.ts`): now exported, so the new scan reuses it.
- `writeThenExec`: a write counts only for a later `chmod` in the same or an enclosing block. Changed in `plan.md` and `design.md` before step 0, after the final gate, because #428 added a test that would have been refused although it only restores the access to a folder.

---

## Accepted limits

None needs a change before merge. Each says when to take it up.

- The `e2e` stub is found through `PATH` in the journey task tests: when a task calls a bare `e2e`.
- `mark.sh` needs a folder in the path it is started by: when a test starts a hook by its bare name.
- The hook links are absolute: when a test runs a committed hooks folder on another machine.
- The scans miss the forms listed in the header of `tests/repo/executable-scan.ts`: when a test uses one.
- `arr.push(["cargo", ...])` would be reported: when one appears; list it.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | `cpu-independent-tests--task-1` | `a8cfdcc0..12507056` | PASS | `3699d822` |
| Task 2 | `cpu-independent-tests--task-2` | `a8cfdcc0..e288c7c4` | PASS | `4b35cde7` |
| Task 3 | `cpu-independent-tests--task-3` | `a8cfdcc0..653ba112` | PASS | `303354c9` |
| Task 4 | `sequential` | `315e01fa..4713f5a0` | PASS after three fix rounds | - |
| Task 5 | `sequential` | no code | - | - |

---

## Next step

The user decides whether the two tests with a known or likely time cause are fixed in this change. Then `task check` must pass on the final commit, before or in `/opsx-verify`.
