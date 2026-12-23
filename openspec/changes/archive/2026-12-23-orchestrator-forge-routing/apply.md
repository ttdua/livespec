# Apply Receipt

**Change**: `orchestrator-forge-routing`
**Iteration**: `1`
**Applied at**: `2026-12-23T16:43:02+0700`
**Executor**: `subagent-driven-development` (`superspec.implementer` per task, `superspec.task-reviewer` per review)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.orchestrator-forge-routing`
- **Worktree branch**: `orchestrator-forge-routing`
- **Feature branch**: `change/orchestrator-forge-routing` (created at `5910141f`, because the session already ran in the worktree of the change branch)
- **Base branch**: `main` (branch point `749c2612`)

---

## Commits

- **Range**: `5910141f..e7c009e6`, plus the commit that updates this receipt
- **Count**: `31`

---

## Tasks

- **Completed**: `23 of 23` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

No public contract differs from the plan. Internal ones:

- `202701020000_inputs_routing_issues`: `routing_issue_links` gains `kept integer not null default 0`. A link kept by a redirect must outlive later redirects, also after the message returns to that change. Recorded in plan.md and design.md (D3).
- `shapeRouting`: takes `(deps, message, route: ShapeRoute)` instead of positional arguments; `addMessageSources` is shared with thread replies.
- `ForwardRouting`: a union on `mode`, so `keepLinks` is required for `redirect` and absent for `record`.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | `orchestrator-forge-routing--task-1` | `5910141f..0e872892` | PASS | `f268cb98` |
| Task 2 | `orchestrator-forge-routing--task-2` | `5910141f..26e5d3c9` | PASS | `d66c6e91` |
| Task 3 | `orchestrator-forge-routing--task-3` | `5910141f..6ae45fe1` | PASS | `c53c9bc6` |
| Task 4 | `sequential` | `0ec31be5..95007cb4` | PASS | — |
| Task 5 | `orchestrator-forge-routing--task-5` | `15ef94c4..165f872c` | PASS | `6309b78b` |
| Task 6 | `orchestrator-forge-routing--task-6` | `15ef94c4..184b3a23` | PASS after 1 fix round | `b9b35e35` |

Final whole-branch review over `5910141f..6f871368`: approve with fixes, no blocker. Its one major finding was a wrong rollback note in design.md (corrected in `b43f147a`). One fix wave `b43f147a..1612f9b9` took the minors marked for this change; the scoped re-review found all of them addressed and one new finding, comments in production code, removed in `4bd15f94` (review PASS).

Follow-up approved by the owner after the first receipt, `de4652e3..e7c009e6` (task 2.4 and two tests): issue titles, related issues and the titles in chip labels reach the Shaping agent only inside data blocks. The first review found the chip labels; the fix was re-reviewed and approved.

---

## Validation at `e7c009e6`

- `task check`: exit 0, 8270 pass, 0 fail.
- `task e2e:journeys:replay`: 176 of 176. `task e2e:playwright`: 173 of 173.
- Earlier E2E runs failed while other worktrees loaded the machine: single timeouts at load averages above 110, and at above 230 the dev server did not answer within 60 seconds, so no test ran. The runs above were made once the load had fallen to 80 and less.
- Not done: a run with a real model and a real forge. The skill texts are checked for wording only.

---

## Rulings

- A refused redirect with a forge code answers HTTP 409, like every refusal except a missing target.
- Comments this branch added to production code were removed: the owner's global rules changed during the session and now forbid them.

## Deferred

- A new Shaping whose routing was not stored before a crash needs the forge on replay: #308 (`shape-replay-without-forge`, wave 11).
- The context text has no total bound, and `contextOf` can list one issue twice: #309 (`shaping-context-bounds`, wave 11).
- Not planned: aborting forge reads after the 10 second limit. They are reads, and the adapters end each request after 30 seconds. Trigger: logs that show such reads piling up.

---

## Next step

Run `/opsx-verify`. Before the merge, check that `main` has no migration newer than `202701020000`; it is one commit ahead of the branch point (`8697c060`) and merged cleanly in a dry run.
