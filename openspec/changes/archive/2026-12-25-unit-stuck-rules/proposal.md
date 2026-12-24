## Why

A stuck unit can lose its way back to the user. When it is no longer stuck and later becomes stuck again, the answered request of the first time is still attached to it, so nobody is asked and the unit cannot continue. Related rules have the same cause: a start, a finish or a recovery acts on facts that are out of date. This has to be fixed before `mcp-tools-change` (#40) lets a review run while a unit finishes, which makes these cases easy to reach.

## What Changes

**Lifetime of a Stuck request (#306)**
- From: one request per unit and budget, kept until the user answers `continue`
- To: one request per stuck episode; it is detached, and withdrawn if still open, when the unit is no longer stuck
- Reason: the question has no meaning once the unit is not stuck, and a new episode needs a new question
- Impact: non-breaking; a request can leave "waiting for you" as withdrawn, with its reason

**Stuck after the last round (#333)**
- From: raised whenever the unit is not done after its last round
- To: raised by the finish only when that round is red; after a green round, by the next refused `start` or `finish`
- Reason: the fix worked, and closing the finding is usually all that is left
- Impact: non-breaking; the `green` message of the fix loop no longer mentions a Stuck request

**Start of a changed contract (#345)**
- From: the result of the old `Verify` is recorded for the new contract
- To: refused with `unit-changed`, recording nothing
- Reason: the new contract would have a red start it never ran
- Impact: non-breaking; `finish` already answers this code

**Findings opened during a finish (#386)**
- From: the finish is recorded from the findings read before `Verify`
- To: it is recorded from the findings read after it; a finish without a new commit that merges nothing, while something is left to fix, is refused with `no-commits`, unless only the run in the change worktree was missing
- Reason: such a round is used up although nothing was fixed
- Impact: non-breaking

**Recovery of missed answers (#319)**
- From: one unreadable request stops the recovery of all answers, and every failed app start adds an effect
- To: failures are reported per request, and at most one new `units.resume` effect is outstanding
- Reason: one damaged row must not hold back other units and projects
- Impact: changes the `RequestAnswers` port of `@livespec/units` and adds an outbox operation to `@livespec/store`; both are used only inside this repository

Also covered: a test for a unit that becomes stuck because its contract changed after a green last round (from #246), and an answer of an earlier episode that must not restart the budget (from #239).

Out of scope: restarting the budget of a unit rewritten after a return to `plan` (#392), and who may close a finding.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `units-and-evidence`: "Fix-loop budget", "Unit amendments", "Clean worktree and unit trailer", "Units changed event", "Missed request answers are applied", "Recovery skips what is not waiting" and "Failed request answers are retried" change as described. New: "End of a stuck episode", "Check for ended stuck episodes", "New stuck episode", "Start of a changed contract" and "Finding opened during a finish". No scenario is dropped.
- `fix-loop`: "Messages to the main agent" no longer mentions a Stuck request in a `green` message. No scenario is dropped.
- `sqlite-store`: new "Rearming an effect" and "Rearming a running effect"; "Transaction helper with event collection", "Effect dispatch after commit", "Effect retries and failure reporting" and "Commit listeners" take a rearmed effect into account. No scenario is dropped.
- `composition-root`: "Units answer recovery wiring" also covers the end of a stuck episode. No scenario is dropped.

## Impact

- Code: `packages/units`, `packages/store` (outbox), `packages/fix-loop` (message text) and the units request adapter in `apps/web/src/lib/server/composition/unit-requests.ts`.
- Tests: the three packages and `tests/web/composition/`. No user journey is added, because no screen or user action changes.
- Docs: `docs/design/workbench/30-platform.md` §7, the round tables in `01-workflow.md` and `20-agents.md`, and `packages/store/README.md`.
- No database migration and no new dependency.
