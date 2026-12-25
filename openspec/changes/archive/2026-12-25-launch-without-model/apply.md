# Apply Receipt

**Change**: `launch-without-model`
**Iteration**: `1`
**Applied at**: `2026-12-25 02:45`
**Executor**: `subagent-driven-development` (`superspec.implementer`, `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.launch-without-model`
- **Worktree branch**: `launch-without-model`
- **Feature branch**: `launch-without-model` (the session already ran in the change's own worktree, so both branches are the same)
- **Base branch**: `main`

---

## Commits

- **Range**: `ef1612e9..6848968b` (this receipt is committed after it)
- **Count**: `11`

---

## Tasks

- **Completed**: `18 of 18` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- `DeciderStore.listTuningDecisions` (internal): `limit` counts launches instead of rows, and refusals inside the window are returned too. Counting rows let refusals push samples out of the tuning window. Recorded in plan.md after the final review.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | sequential | `ef1612e9..d73aa9d7` | Approved | none |
| Task 2 | sequential | `1ffcc0be..46dbb689` | Approved after 1 fix round | none |
| Task 3 | sequential | `883d62d7..b8c4a2b3` | Approved after 1 fix round | none |
| Task 4 | sequential | `4ea0bd4a..1b33ac19` | Covered by the final review | none |
| Final fix wave | sequential | `137b0a2b..6848968b` | Approved | none |

---

## Checks

| Check | Commit | Result |
|---|---|---|
| `task check` | `6848968b` | exit 0, 10283 pass, 0 fail |
| `task test:os` | `1b33ac19` | exit 0, 16 pass |
| `task e2e:technical:replay` | `1b33ac19` | exit 0, 216 passed |
| `task e2e:journeys:replay` | `1b33ac19` | exit 0, 206 passed |

The first `task e2e` ended with `APP_UNREACHABLE` before any test, at a load average of about 225. The browser checks and `task test:os` were not repeated after the final fix wave, which changed only the tuning query of the decider store; verify runs them again.

---

## Left open

- A read that throws while a waiting launch is served drops the launch until the next recovery. It existed before for a first decision and now also applies to a launch with a kept decision. Tracked in #398.
- Launches without a tier score, or of an older rubric, count toward the tuning window limit, so a window may hold fewer samples than allowed. It existed before. Tracked in #399.
- A pinned launch reads the efforts and free slots of the eligible models at every attempt. Revisit when scheduling is measured to be slow.
- A change of the decider list does not wake a waiting launch: #394.

---

## Next step

Run `/opsx-verify`.
