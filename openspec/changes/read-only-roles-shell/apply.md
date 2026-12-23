# Apply Receipt

**Change**: `read-only-roles-shell`
**Iteration**: `1`
**Applied at**: `2026-12-23T15:29:24+07:00`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, reviews `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.read-only-roles-shell`
- **Worktree branch**: `read-only-roles-shell`
- **Feature branch**: `change/read-only-roles-shell`, created at the scaffold commit `687a0b40`. The branch checked out before step 0 already had the change's name, so it became the worktree branch.
- **Base branch**: `main` (branched from `749c2612`; `origin/main` had moved to `8697c060`, which merged without conflict in a trial merge at `aebf223e`)

---

## Commits

- **Range**: `687a0b40..47728680` (this receipt is one commit later)
- **Count**: `37`

---

## Tasks

- **Completed**: `21 of 21` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

All internal; the public contracts `SessionConfinement` and `CreateSessionRequest` are as planned.

- `isLockingConfinement`: new. The adapter also refuses a confinement that would lock nothing (Task 1 review).
- `sandboxCommand` on Linux: `--unshare-user --unshare-pid … --proc /proc` added, against a set-uid `bwrap` and against processes that outlive their session (reviews of Tasks 1 and 4).
- `lockedPaths`: removed; `createLocator` added. The locked list comes from locations remembered for the life of the daemon (final review).
- `CopyFiles`: resolves `CopyOutcome` with an optional exit code and timeout flag, so a failure names a safe cause (final review).
- `createRemovals`: takes the logger, to log a rejection (final review).
- `PassThroughSandbox` (test fake): counts `check` calls.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 Sandbox and adapter | `read-only-roles-shell--task-1` | `687a0b40..c77955ab` | Approved after 1 fix round | `44422dc8` |
| 2 Working copy of a checkout | `read-only-roles-shell--task-2` | `687a0b40..4aa89fc2` | Approved after 1 fix round | `251c1613` |
| 3 Role prompts | `read-only-roles-shell--task-3` | `687a0b40..f71ec101` | Approved | `1284db9c` |
| 4 Session scratch folders | `read-only-roles-shell--task-4` | `a6e8e534..48aa18ca` | Approved after 2 fix rounds | `65e97925` |
| 5 Session pool and wiring | `sequential` | `92b6c3ba..8c94c54c` | Approved | none |
| 6 Real sandbox tests and CI | `read-only-roles-shell--task-6` | `a6e8e534..f022492c` | Approved after 2 fix rounds | `fb097309` |
| 7 Smoke tests and documentation | `sequential` | `4c0bd147..c4644b5d` | Approved | none |

Final whole-branch review over `687a0b40..aebf223e`: 5 Important, 0 Critical. Fix wave `5541c3d1..eac4e830`, re-review Approved.

---

## Evidence at the end of apply

- `task check`: exit status not captured by the final piped run; its test step gave 8311 pass, 4 skip, 0 fail. `task lint`, `task test:rust`, `task test:go` and `task build:web` were then run separately, each exit 0.
- `task test:os` on macOS 15.7.3: 16 pass, 1 skip. The same suite in a Linux container (relaxed security options, as root): 15 pass, 2 skip.
- `task test:smoke`: `pi`, `opencode` and `claude` pass; `pig` not run (no working provider).

## Open points

1. **Start of sandboxed `pi` sessions.** Their empty temporary folder makes pi rebuild its extension cache. Measured 4.7 to 5.5 s, and 22 s once under high load, against a limit of 10 s in `pi-acp`; the smoke test failed once for this reason and passed in the last run. No approved artifact covers a fix. Owner decides.
2. **Hooks and filters of the daemon's git** still come from `~/.gitconfig`, which a read-only session can write. Reproduced for a hook. Owner decides.
3. **Before the app opens reviewers or verifiers:** cancel a running copy and run it outside the scheduler's pass; close the remaining window in which a macOS process that outlived a daemon crash can change a copy that is being resumed. Issues need the owner's approval.
4. **Not verified:** `ci.yml` on GitHub, default Ubuntu 24.04 or later, `ocd`, `pig` with the real sandbox.

---

## Next step

Run `/opsx-verify`.
