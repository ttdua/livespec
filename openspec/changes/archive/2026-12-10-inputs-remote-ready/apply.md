# Apply Receipt

**Change**: `inputs-remote-ready`
**Iteration**: `1`
**Applied at**: `2026-12-09 12:38` (UTC)
**Executor**: `subagent-driven-development` (implementer: superspec.implementer; task reviewer and final whole-branch reviewer: superspec.task-reviewer)

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.inputs-remote-ready`
- **Worktree branch**: `inputs-remote-ready`
- **Feature branch**: `change/inputs-remote-ready`
- **Base branch**: `main`

---

## Commits

- **Range**: `471b345..8b7a86c` plus this receipt commit
- **Count**: `13`

---

## Tasks

- **Completed**: `17 of 17` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

- none (plan Contracts shapes unchanged). Global Constraint amended: spans of plain-value reads (`InputQueue.list`, `RoutingLog.list`) use `deps.tracer.span` directly, because `traced()` only types `Result`-returning functions.

---

## Lanes

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| 1 | sequential | `471b345..a8642a1` | Approved (1 fix round) | n/a |
| 2 | sequential | `4bff9d2..dbe68e9` | Approved (1 fix round, ruling on spans) | n/a |
| 3 | sequential | `e9ec090..a27b331` | Approved | n/a |
| 4 | sequential | `c8da715..f03b52d` | Approved | n/a |
| 5 | sequential | `b94e2d8..ed403ff` | Approved | n/a |
| final | sequential | `471b345..dd96179`, fix `8b7a86c` | Ready to merge: Yes | n/a |

---

## Next step

Run `/opsx-verify`.
