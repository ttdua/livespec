# Apply Receipt

**Change**: `cpu-independent-tests`
**Iteration**: `2`
**Applied at**: `2026-12-26T09:07:34+0700`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`; task and final review `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.cpu-independent-tests`
- **Worktree branch**: `cpu-independent-tests`
- **Feature branch**: `change/cpu-independent-tests` (created at the step 0 commit `a8cfdcc0`, because the session already ran in the worktree of branch `cpu-independent-tests`)
- **Base branch**: `main` (at `f0716a9a`; the branch was fast-forwarded to it before step 0)

---

## Commits

- **Range**: `a8cfdcc0..f9b85fcb` (the commit of this receipt follows)
- **Count**: `22`, lane merges included
- **Iteration 1**: `a8cfdcc0..376961f0` (tasks 1 to 5). **Iteration 2**: `069f9baf..f9b85fcb` (task 6, added with the user's approval, and task 5 again)
- **Final review** of `a8cfdcc0..1f901d82`: no blocking finding, four minor ones. Two were fixed (`f9b85fcb`, comment only, and `brainstorm.md`); the other two are under "Accepted limits".

---

## Tasks

- **Completed**: `14 of 14` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

---

## Validation

On `1f901d82`; the only later code change is a comment (`f9b85fcb`).

| Run | Load average | Result |
|---|---|---|
| `task test:unit`, 3 in a row beside 20 CPU jobs | 61, 145, 134 at the start | 12333 pass, 0 fail, each |
| Web type check, 20 in a row beside 20 CPU jobs | 135 at the end | 20 pass, 4.3 to 8.7 s |
| `task check`, twice | 131 and 79 at the start | exit 0 in 265 s and 185 s |

The change raises no timeout and adds no retry, and changes no production code, dependency or `Taskfile.yml`.

**Failures in iteration 1**, in tests the branch had not changed then:

- **"Restart delivers unread Inputs once"** (part of #327), 1 of 5 unit runs under load. Cause: the test read what was sent 100 ms after the first prompt, but under load the held Inputs come in the next prompt. In 480 runs under load 10 were late, by at most 156 ms more, and no Input was lost. Fixed in task 6. A prototype of the fix passed 320 of 320 runs under load; the final version waits for one more condition.
- **"discovers, edits and limits slots against a fake ACP agent"**, 1 of 2 `task check` runs on `376961f0`. Likely cause: the wall-clock limit of 10 s that the test gave the agent check; it stopped after 10.2 s, and the error code was not recorded. Fixed in task 6; a failure now prints its code. The prototype passed 320 of 320 runs under load.
- **`recorded_exchange_matches_pi_acp`** (Rust, #314), 1 of 2 `task check` runs on `376961f0`: cause not established, not part of this change. It can still fail a push.

**Not reproduced, cause unknown:** the failures of `idle-stream.test.ts`, `project-hooks.test.ts` and "Pool and adapter use the same sandbox" listed in #272. This change does not claim to fix them.

---

## Contract deviations

All are internal.

- `cargoRuns`, `writeThenExec`: signatures as planned, wider input. An argument list counts as any argument of a call, and `cargo`, `chmod` or a script path also as the program of a spawn or exec call. Reason: the task review showed that `run(dir, ["cargo", ...])` and `execFileSync("cargo", ...)` were missed, which the spec refuses.
- `callsCargo`: also sees `/usr/bin/cargo` and `"cargo"`. Same reason.
- `enclosingOpen` (`tests/repo/determinism-scan.ts`): now exported, so the new scan reuses it.
- `writeThenExec`: a write counts only for a later `chmod` in the same or an enclosing block. Changed in `plan.md` and `design.md` before step 0, after the final gate, because #428 added a test that would have been refused although it only restores the access to a folder.
- `injectedDeadlines`: signature as planned; it also sees a numeric limit for a real probe (task 6).

---

## Accepted limits

None needs a change before merge. Each says when to take it up.

- The `e2e` stub is found through `PATH` in the journey task tests: when a task calls a bare `e2e`.
- `mark.sh` needs a folder in the path it is started by: when a test starts a hook by its bare name.
- The hook links are absolute: when a test runs a committed hooks folder on another machine.
- The scans miss the forms listed in the header of `tests/repo/executable-scan.ts`: when a test uses one.
- `arr.push(["cargo", ...])` would be reported: when one appears; list it.
- "Restart delivers unread Inputs once" does not see a second copy sent after its wait ends: when an Input is ever sent twice. The test of the same name in `packages/session-pool/tests/server/recovery.test.ts` checks this on a scripted port.
- No guard refuses a fixed sleep in a unit test (about 60 lines have one), and some tests of the probes pass a limit of 8 or 10 s and must succeed: when one fails under load. No issue tracks this yet; one is proposed to the user.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | `cpu-independent-tests--task-1` | `a8cfdcc0..12507056` | PASS | `3699d822` |
| Task 2 | `cpu-independent-tests--task-2` | `a8cfdcc0..e288c7c4` | PASS | `4b35cde7` |
| Task 3 | `cpu-independent-tests--task-3` | `a8cfdcc0..653ba112` | PASS | `303354c9` |
| Task 4 | `sequential` | `315e01fa..4713f5a0` | PASS after three fix rounds | - |
| Task 6 | `sequential` | `069f9baf..0c220d2f` | PASS after two fix rounds | - |
| Task 5 | `sequential` | no code; repeated after task 6 | - | - |

---

## Next step

Run `/opsx-verify`.
