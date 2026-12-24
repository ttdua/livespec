# Apply Receipt

**Change**: `fix-loop`
**Iteration**: `2` (corrections after the first verification, approved by the user)
**Applied at**: `2026-12-24 13:14`
**Executor**: `subagent-driven-development` (implementer: `superspec.implementer`; task and final review: `superspec.task-reviewer`)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.fix-loop`
- **Worktree branch**: `fix-loop`
- **Feature branch**: `change/fix-loop`
- **Base branch**: `main`

---

## Commits

- **Range**: `388bd0b2..204f11dc` (this receipt follows it); iteration 2 is `0d109c35..204f11dc`
- **Count**: `74`, lane merges included
- `task check` on `204f11dc`: exit 0 (run by the implementer; the verify step runs it again).

---

## Tasks

- **Completed**: `44 of 44` checkboxes in tasks.md flipped to `- [x]` (6.5 was added during apply, group 11 after the first verification)
- **Remaining**: `none`

---

## Contract deviations

**Public, decided by the user**
- `ModelPools.eligibleModels`: new. `candidates` hides busy models, so round 4 and pinned sessions launched on the wrong model and "no model" looked like "busy" (user's decision, 2026-12-24).

- `LoopRound.phaseId`: new, so that a review range stays inside one phase (user's decision after the first verification, 2026-12-24).

**Public, added by the agent and confirmed by the user (2026-12-24)**
- `roundFourShortlist` (`@livespec/decider`): new export, so that the session pool and the rules fallback share one rule. Noted in plan.md after the fact.
- `PoolSessionStateName` (`@livespec/scouts`) gains `resting`, as planned.

**Internal**
- Migrations renamed to `202701040000_sessions_dispatch_facts` and `202701040001_fixloop_create_tables`: #228 merged `202701030000_sessions_turns` first.
- `pinnedDecision` takes no `core`.
- `reviewRange` takes the persona, which is part of a review subject.
- `recordStops` takes an optional `leftBuildAt`; `replaceBuild` writes build, attempt and effects in one transaction; the driver has `runNow` and `retryLater`; `release` applies to every open implementer session of the unit.
- `FixLoopRepository.reviewByRound` is removed; nothing used it.
- A note clears the wait for an answer before it is enqueued, not after.
- Turn-end and launch-blocked listeners of builds and reviews share `session-listeners.ts`.

**Spec changes made during apply**
- `session-pool`: round 4 and pinned launches wait for a busy model; `no-model` also when no eligible model can be used and none is busy.
- `units-and-evidence`: "Worktree of a unit being fixed" (the cleanup deleted unmerged commits; found by the final review and reproduced).
- `fix-loop`: a halt with `dirty-worktree` names the worktree; a review range counts only rounds of the same phase; a question without a main session does not mark the build as waiting.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | `fix-loop--task-1` | `dd8f0f29..ea4b031e` | PASS | `82513b98` |
| 2 | `fix-loop--task-2` | `dd8f0f29..7bece13a` | PASS | `f11c77c1` |
| 3 | `fix-loop--task-3` | `dd8f0f29..017df3a4` | PASS after 1 fix round | `c7ea718f` |
| 4 | `fix-loop--task-4` | `dd8f0f29..fc754f56` | PASS | `320e81ba` |
| 5 | `fix-loop--task-5` | `e375847d..2d25dc25` | PASS | `6eaf77cd` |
| 6 | `fix-loop--task-6` | `9f7b4bfa..13349362` | PASS after 3 fix rounds | `527c4669` |
| 7 | `fix-loop--task-7` | `e375847d..6a9748e7` | PASS | `32f7b01b` |
| 8 | `fix-loop--task-8` | `1cbfaa97..fe8cc99f` | PASS after 1 fix round | `0d19565d` |
| 9 | `fix-loop--task-9` | `535770d9..50156913` | PASS after 1 fix round | `cd893c9f` |
| 10 | `fix-loop--task-10` | `c2f32384..61d7aca4` | PASS | `40ace596` |
| 11 | sequential | `0d109c35..204f11dc` | PASS | n/a |
| Final review | sequential | `89b97108..3d452a5c` | CHANGES_REQUESTED, then PASS after one fix wave | n/a |

`3d452a5c` is a one-line follow-up of the last review, made by the parent and covered by `task check` only.

---

## Known limitations

- Tests ran with scripted agents only; no real agent was driven through the loop. Nothing calls the service until the tools of #40 exist.
- A unit of difficulty `low` halts with `no-model` when no `basic` model is enabled and `allowTierDown` is off (existing decider rule).
- Several parts were written before their tests (tasks 8, 9 and 10); their tests were checked afterwards by removing the behaviour.
- Tracked: #370 (commits of a round whose finding was closed meanwhile), #371 (effort of round 5 on a busy session), #333, #345, #346, #363 (the `no-model` case above). #368 (waiting launches in the pool), #369 (a recovery successor stored after the last read of the review close; also the column `fixloop_review.round_id`, which is written and no longer read).

---

## Next step

Run `/opsx-verify`.
