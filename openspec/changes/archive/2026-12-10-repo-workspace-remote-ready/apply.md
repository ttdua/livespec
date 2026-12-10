# Apply Receipt

**Change**: `repo-workspace-remote-ready`
**Iteration**: `1` (plus a CI fix commit `a6c6a18` after finalize, recorded below)
**Applied at**: `2026-12-10 15:00`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`, reviewer: `superspec.task-reviewer`, sequential lanes in one worktree)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.repo-workspace-remote-ready`
- **Worktree branch**: `repo-workspace-remote-ready`
- **Feature branch**: `change/repo-workspace-remote-ready`
- **Base branch**: `main`

---

## Commits

- **Range**: `538208e..a6c6a18`
- **Count**: `14` commits after the artifacts commit `538208e` (code, tasks.md ticks, receipts, finalize, CI fix)

---

## Tasks

- **Completed**: `12 of 12` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

none. Internal additions that are not in the plan's Contracts table: `onSpawn` in `CommandRunner` and `ExecOptions`, `CloneReporter` (`clone-reporter.ts`), `discardClone`/`TargetState` (`clone-cleanup.ts`), `CloneEmitter.close()`, `createCloneEmitter`, exported `Schedule` type, and `createProgressParser().end()` (flushes an unterminated final fragment; added in the Task 2 fix round).

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | sequential | `538208e..d5fafba` | Approve with notes (0 rulings) | n/a |
| Task 2 | sequential | `4d44138..7c3b726` | Approve after 1 fix round | n/a |
| Task 3 | sequential | `bfcbabd..bbd7c3a` | Approve with notes, addressed | n/a |
| Task 4 | sequential | `bbd7c3a..7fc493f` | covered by whole-branch review | n/a |
| Whole branch | n/a | `538208e..7fc493f` (+ `2f294e5` test) | Approve with notes, finding 1 addressed | n/a |

Known limitations (accepted): progress text may appear in failure messages of a failed `--progress` clone; the real-git progress test over `file://` and the authenticated test server only see the phases git prints for a tiny repository (`counting`, `resolving`); the SIGKILL escalation assertion is tracked in #135.

`bun run check` exit 0 (3376 tests pass) at HEAD.

---

## Post-finalize CI fix

PR #134 CI failed on `GitCli.clone with real git > abort during a hanging clone leaves no directory and no child` (ubuntu-26.04 uses uutils `sleep`, which exposed that the test's clone failed at once instead of hanging, and that an aborted git left its helper process behind). Commit `a6c6a18`:

- `runner.ts`: git is spawned in its own process group and SIGTERM/SIGKILL go to the group, so helpers git started stop with it. This closes the earlier "kill targets the git process only" limitation.
- `git-cli.clone.test.ts`: the hanging clone uses `exec sleep <n> #` and asserts that the clone really hangs before aborting.
- `runner.test.ts`: new test that an abort leaves no helper process (red with the old runner, green with the fix).

Reproduced and verified in an `ubuntu:26.04` container (old code 3/3 red, fixed code 3/3 green); `bun run check` exit 0 (3377 pass); CI green.

---

## Next step

Run `/opsx-verify`.
