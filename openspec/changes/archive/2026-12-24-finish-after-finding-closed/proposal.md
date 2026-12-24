## Why

When the finding a fix round works on is closed before the round finishes, the unit counts as `done` although its round is still open. `finish` and `start` are then both refused, the build halts, the round's commits stay on the unit branch, and the change can leave the build phase without them. This has to be fixed before the tools of #40 give agents `close_findings` and `dispatch_subagent`, which make the case easy to reach.

## What Changes

**Status of a unit with an open round**
- From: the unit is `done` as soon as its findings are closed
- To: the unit is `running` until its round finishes
- Reason: `done` has to mean that nothing of the unit is waiting to be merged
- Impact: non-breaking; dependent units and the exit of the build phase wait for the round

**Finishing without a new commit**
- From: refused with `no-commits`, except when only the evidence of a merge is missing
- To: also accepted when the unit is already merged for its current contract and none of its findings is open
- Reason: such a round has nothing left to fix and must be able to end
- Impact: non-breaking; the finish still runs `Verify`, records a receipt and counts as a round

**Implementer task**
- From: a task without open findings does not say what is left to do
- To: it says that nothing is left to fix and that a report without a new commit is accepted
- Reason: otherwise the implementer may look for work that no longer exists
- Impact: non-breaking

Out of scope: a command that discards a round's commits, #333 and #306.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `units-and-evidence`: "Derived unit status", "Clean worktree and unit trailer" and "Worktree of a unit being fixed" change as described above. No scenario is dropped.
- `fix-loop`: "Implementer task" gains the statement above; "Finishing a round" keeps its rule and gains scenarios for a finding closed during the round. No scenario is dropped.

## Impact

- Code: `packages/units` (status and finish decisions) and `packages/fix-loop` (implementer task).
- Tests: both packages and `tests/web/composition/fix-loop.test.ts`. No user journey is added, because no screen or user action changes.
- Docs: the derived unit states in `docs/design/workbench/10-user-and-web-ui.md`.
- No change to a public signature, the database schema or a dependency. Status is derived, so a unit already caught in this state becomes `running` after the update and can be dispatched or finished.
