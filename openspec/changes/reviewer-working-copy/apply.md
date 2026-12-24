# Apply Receipt

**Change**: `reviewer-working-copy`
**Iteration**: `1`
**Applied at**: `2026-12-25 06:03`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, reviews `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.reviewer-working-copy`
- **Worktree branch**: `reviewer-working-copy`
- **Feature branch**: `change/reviewer-working-copy` (created at apply step 0 from the same commit, because the worktree already stood on a branch with the change's name)
- **Base branch**: `main`

---

## Commits

- **Range**: `0d56eda2..6719fd8e` (this receipt follows as one more commit)
- **Count**: `35`

---

## Tasks

- **Completed**: `22 of 22` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Validation

On `bb581f31`; only files under `openspec/` changed after it.

| Command | Result |
|---|---|
| `task check` | exit 0; 10 374 unit tests pass, 4 skip, 0 fail |
| `task test:os` (macOS 15, nono 0.84.0) | exit 0; 35 pass, 2 skip |
| `task e2e`, twice | exit 0 both times; 216 technical checks, 208 journeys |
| `tests/os/sandbox.os.ts` on Linux arm64, default Docker, ordinary user | exit 0; 32 pass, 5 skip |
| Smoke tests with `pi`, `opencode` and `claude` (macOS) | passed at Task 7 (`a0a003eb`); not repeated after the final fixes |

Not tested: `pig` and `ocd` under nono, real agents on Linux, x86_64 Linux, `setup-nono` on a GitHub runner.

`tests/e2e/drafts.check.ts` timed out once while `task check` and `task test:os` ran beside it; it passed in every later run and the cause is not known.

With the parent check of the `mkdir` guard removed on purpose, the race test failed in 1 of 2 runs: it can miss a regression of that guard in a single run.

---

## Open for the owner

Linux: a process that outlives its session can swap a build folder for a link before nono opens it, and the next session can then write to the source behind the link (reproduced with nono 0.84.0). macOS is fixed. The requirement "Processes that outlive a session" does not hold on Linux as written, so either the spec names the limit or the change gets a stricter rule there.

---

## Contract deviations

No `public` contract differs from the plan.

- `createAgentSandbox`: required `env`, because a package may not read `process.env`.
- `SessionScratchDeps.openFolders`: also takes the locked paths and the roots that hold the checkout, so that caches and build folders are judged against what the session really locks.
- `openableCaches` replaces the export of `existingPaths` and `existingOwnFiles`: the lock rule stays in one place.
- `SandboxRefusal` (new) and `details.sandboxRefusal` on the port error: a refused agent folder has to reach the user.
- `spawnConfined`: extra `spawned(proc)`, called in the turn of the spawn, so that a close cannot miss the process.
- `HostPaths` and readable access: a linked path is granted as written and as its real path; git's global ignore and attributes files, and on Linux `/usr/libexec` and `/usr/include`, are readable too.
- `BuildFolders.open().refused`: also names found folders refused with `git-data` or `failed`.
- `endCompleted` takes `outdated`; `LoopVerdict` is an internal alias.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `reviewer-working-copy--task-1` | `0d56eda2..d0888ec5` | approved after 1 fix round | `fe9e48d4` |
| 2 | `reviewer-working-copy--task-2` | `0d56eda2..e62277c5` | approved after 1 fix round | `56e2c49b` |
| 3 | `reviewer-working-copy--task-3` | `0d56eda2..75340f63` | approved | `8fc91549` |
| 4 | `reviewer-working-copy--task-4` | `2091dad5..94e52ea5` | approved after 1 fix round | `4c44c615` |
| 5 | `reviewer-working-copy--task-5` | `e1d68ab5..69318f65` | approved after 1 fix round | `bec4a132` |
| 6 | sequential | `9b69ddde..d7661ff3` | approved, 1 fix round for minors | — |
| 7 | sequential | `d7661ff3..3f6a497d` | approved after 1 fix round | — |
| Final review | sequential | `e8f071e2..bb581f31` | ready with fixes; fix wave approved | — |

---

## Next step

Settle the Linux point above, then run `/opsx-verify`. `main` has moved to `f244b67b` (#400) and touches `packages/fix-loop` and its spec; that is integrated at finalize.
