# Apply Receipt

**Change**: `orchestrator-forge-routing`
**Iteration**: `1`
**Applied at**: `2026-12-23T15:09:54+0700`
**Executor**: `subagent-driven-development` (`superspec.implementer` per task, `superspec.task-reviewer` per review)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.orchestrator-forge-routing`
- **Worktree branch**: `orchestrator-forge-routing`
- **Feature branch**: `change/orchestrator-forge-routing` (created at `5910141f`, because the session already ran in the worktree of the change branch)
- **Base branch**: `main` (branch point `749c2612`)

---

## Commits

- **Range**: `5910141f..4bd15f94`, plus the commit of this receipt
- **Count**: `25`

---

## Tasks

- **Completed**: `22 of 22` checkboxes in tasks.md flipped to `- [x]`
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

---

## Validation at `4bd15f94`

- `task check`: exit 0, 8261 pass, 0 fail.
- `task e2e:playwright`: 173 of 173.
- `task e2e:journeys:replay`: 176 of 176 on the second run. The first run had one timeout (`App settings form / Change the outbox retention`) while other worktrees loaded the machine (load average above 110). An earlier full run at `6f871368` had three journey timeouts and one Playwright timeout of the same kind; those files passed when run alone, and both suites passed in full at `1612f9b9`.
- Not done: a run with a real model and a real forge. The skill texts are checked for wording only.

---

## Rulings

- A refused redirect with a forge code answers HTTP 409, like every refusal except a missing target.
- Comments this branch added to production code were removed: the owner's global rules changed during the session and now forbid them.

## Deferred, no issue yet

- The 10 second forge read limit does not abort the calls. Trigger: `ForgePort` takes a signal.
- A new Shaping whose routing was not stored before a crash needs the forge on replay. Trigger: seen in use, or with #263.
- `contextOf` can list one issue twice, as a reference and as an issue. Trigger: with #46.
- Issue titles stay outside the data block, as specified. Trigger: a hardening change.
- The context text has a bound per source but none in total, and the living spec words it ambiguously.
- Tests: refused `issues` through `record` and `redirect`; a kept link when the same change gets other issues. Trigger: the next change to `linkDiff` or its validation.

---

## Next step

Run `/opsx-verify`. Before the merge, check that `main` has no migration newer than `202701020000`; it is one commit ahead of the branch point (`8697c060`) and merged cleanly in a dry run.
