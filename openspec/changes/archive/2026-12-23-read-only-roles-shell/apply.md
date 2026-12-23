# Apply Receipt

**Change**: `read-only-roles-shell`
**Iteration**: `2` (tasks 8 and 9 added on the owner's decision of 2026-12-23)
**Applied at**: `2026-12-23T17:28:13+07:00`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`, reviews `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.read-only-roles-shell`
- **Worktree branch**: `read-only-roles-shell`
- **Feature branch**: `change/read-only-roles-shell`, created at the scaffold commit `687a0b40`. The branch checked out before step 0 already had the change's name, so it became the worktree branch.
- **Base branch**: `main` (branched from `749c2612`; `origin/main` had moved to `8697c060`, which merged without conflict in a trial merge at `aebf223e`)

---

## Commits

- **Range**: `687a0b40..0f6c7489` (this receipt is one commit later)
- **Count**: `56`
- **After the receipt**: spec text, verify.md and a merge of `origin/main` (`f87e2fea`); no code of this change was edited

---

## Tasks

- **Completed**: `24 of 24` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

The public contracts `SessionConfinement` and `CreateSessionRequest` are as planned. The shape of `AgentSessionPort` is unchanged; its behaviour is now specified for a close during `create` or `resume` (Task 9 review).

- `isLockingConfinement`: new. The adapter also refuses a confinement that would lock nothing (Task 1 review).
- `sandboxCommand` on Linux: `--unshare-user --unshare-pid … --proc /proc` added, against a set-uid `bwrap` and against processes that outlive their session (reviews of Tasks 1 and 4).
- `lockedPaths`: removed; `createLocator` added. The locked list comes from locations remembered for the life of the daemon (final review).
- `CopyFiles`: resolves `CopyOutcome` with an optional exit code and timeout flag, so a failure names a safe cause (final review).
- `createRemovals`: takes the logger, to log a rejection (final review).
- `PassThroughSandbox` (test fake): counts `check` calls.
- `RunOptions` of the git runner: `hooksPath` added (Task 8, planned).
- `SessionStarts`, `openAgent`, `PoolCore.opening`: new, so that a close ends an agent that is still starting (Task 9 review).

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
| 8 Hooks of the project only | `read-only-roles-shell--task-8` | `ff467fdb..5683684c` | Approved after 1 fix round; `5683684c` holds small follow-ups without a review of their own | `6859461f`, `eb60bb90` |
| 9 Start time limit of pi-acp | `read-only-roles-shell--task-9` | `ff467fdb..875f535f` | Approved after 1 fix round | `e74b06ed` |

Iteration 1: final whole-branch review over `687a0b40..aebf223e`: 5 Important, 0 Critical. Fix wave `5541c3d1..eac4e830`, re-review Approved.

Iteration 2: final review over `2c6d1163..27fed44f`: Approved, 6 Minor. They were fixed after it in small commits up to `0f6c7489`, which had no further review.

---

## Evidence at the end of apply

- `task check` on `0f6c7489`: exit 0; 8363 unit tests pass, 4 skip, 0 fail. A run on `eb60bb90` failed one repository guard (a listed test line had changed); fixed in `0f6c7489`.
- `task test:os` on macOS 15.7.3: exit 0.
- Linux container (relaxed security options, root, git 2.47.3), on `27fed44f`: sandbox, project hook and checkout copy tests, 66 pass, 5 skip.
- `task test:smoke`, on `27fed44f`: `pi`, `opencode` and `claude` pass; `pig` not run (no working provider).
- Real `pi` with an empty extension cache at a load of about 300: `session/new` answered after 26.8 s and, with the cache off, 38.9 s. Both exceed the former 10 s limit.
- Real lefthook 2.3.3: its hooks ran for a commit and a merge of the application, while hooks, templates, a file system monitor and `[hook]` sections planted in `~/.gitconfig` did not run.

## Open points

1. **Token through `insteadOf`.** Reproduced: `url.<base>.insteadOf` in `~/.gitconfig`, which a read-only session can write, sends a clone that carries the forge token to another host. Older than this change. Documented as a limit; owner decides.
2. **Git 2.54.0** still runs hooks defined in `~/.gitconfig`; 2.56.1 does not; the versions between were not tested.
3. **Before the app opens reviewers or verifiers:** #310 (cancel a running copy) and #311 (processes that outlived the daemon on macOS).
4. **Lefthook:** #312 (install after a clone, `pre-push` in Verify, slow hooks).
5. **`pi-acp`:** the 60 s limit takes effect with its next release or a local build.
6. **Not verified:** `ci.yml` on GitHub, default Ubuntu 24.04 or later, `ocd`, `pig` with the real sandbox.

---

## Next step

Run `/opsx-verify`.
