# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `shaping-session-backoff`
**Iteration**: `1`
**Applied at**: `2026-12-23 20:31 (+07:00, 2026-12-23T13:31Z)`
**Executor**: `subagent-driven-development` (implementer `superspec.implementer`; task review, whole-branch review and fix re-review by `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.shaping-session-backoff`
- **Worktree branch**: `shaping-session-backoff`
- **Feature branch**: `change/shaping-session-backoff` (created at the scaffold commit `b954be56`, because the session already ran in a worktree on the change-named branch)
- **Base branch**: `main` (fast-forwarded to `a7bb4bdc` before the scaffold commit)

---

## Commits

- **Range**: `b954be56..38617780` (the commit of this receipt follows and changes only this change directory)
- **Count**: `6`

---

## Tasks

- **Completed**: `5 of 5` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: `none`

Gate: `task check` exits 0 on `38617780` (unit: 8468 pass, 4 opt-in smoke tests skipped, 0 fail; Rust, Go, lint and web build pass).

The gate is not stable on this machine, which ran at a load average of 130 to 230. On `b5363232` it failed five times and then passed; on `38617780` it failed once and then passed. The failures were `pi-acp` Rust tests (among them `pi --version` timing out after 5 s) and, once, the `acp-probe` grandchild-process test in `packages/model-pools`. This change touches neither `crates/` nor `packages/model-pools`. The failures were not reproduced on the base commit, so load as the cause is an inference; #272 and #314 track tests of this kind.

---

## After verify

- `513096a9` merges `origin/main` (`2096b471`, #211); the conflict in `wire.ts` keeps both sides.
- `35edf1e6` makes the test "an ensure within the window is refused" check the logged fields.
- `9d1d71cd` adds the `starting` case of an app start to `brainstorm.md` and `proposal.md`.

No production code changed besides the merge. `verify.md` records the gate on the merged code.

---

## Contract deviations

none. `REPLACEMENT_LIMITS` and `REPLACEMENT_DELAYS_MS` have the planned values and are typed as fixed-length tuples.

---

## Review findings

- **Accepted as a limit (Important, whole-branch review)**: at app start, a Shaping whose stored session is still `idle` or `running` counts as live, so the start's retry opens nothing. When resuming that session then fails, its replacement follows the normal delay, and none opens if the budget is spent or the failure cap is reached. The delta specs hold as written, but `brainstorm.md` and `proposal.md` promised one try at once. Found by reading the code, not by running it. The failure cap already had this gap; the delay and the budget add to it. The owner accepted it on 2026-12-23; `brainstorm.md`, `proposal.md` and `design.md` now state the limit, and #327 tracks it.
- **Fixed in `38617780` (Minor, task review)**: two new test waits used a fixed sleep; one now waits for the close to finish, the other was not needed.
- **Not done (Minor, whole-branch review)**: an ensure that runs after a close can log a spent budget or arm a timer for a closed Shaping. It opens nothing (design D7). To revisit when #56 shows the spent state.

---

## Lanes

> One row per plan task. Lane branch is `<change-name>--task-<N>` or
> `sequential`. The Commit range above covers the lane merges too.

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| `1` | `sequential` | `b954be56..38617780` | PASS (1 minor, fixed in `38617780`) | n/a |

---

## Next step

Run `/opsx-verify`.
