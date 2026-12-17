## Why

Review rounds, findings and their closing rules have no owner yet: `requests` (Define and Plan gates), `units-and-evidence` (unit done) and `change-lifecycle` (`nextPhase`) all depend on ports that nothing implements. After a review the user keeps asking the agent which findings are still open, who will handle them, when, whether new work is needed and why a finding was not fixed. This change makes every finding closed with a recorded disposition and a reason, so no finding is orphaned and those answers come from data.

## What Changes

- New package for review rounds at `HEAD` (whole change always, personas by tags), findings submitted in batches, verifier verdicts, rebuttals, `complete_review` without a verdict, the derived `review-clean` check, `review.finished`, the review-round cap (3 by default) and re-review only after every finding of the previous round is closed.
- Routing proposals per finding: in a unit's files → unit reopened; needs a decision → question; out of scope → follow-up; lowered standards → critical. Routing proposes; it never closes a finding.
- Closing a finding with exactly one disposition: `fixed` (evidence; for code a green `Verify` after the fix commit), `rejected` (a deliberate, complete skip with a reason), `moved-to-change` (an open change of the project, linked by the agent with a reason, no approval), `new-change` or `needs-shaping` (only from the user's answer). Every non-`fixed` disposition carries a reason.
- A finding-scoped `scope-decision` request: when a valid finding has no handling change, the main agent asks the user to choose fix here, new change, Shaping or skip; the application applies the answer. The finding stays open until then.
- Reads: `listFindings(changeId)` (rounds, findings, verdicts, rebuttals, dispositions), `listDeferredFindings(projectId)` (handed-off findings with the target's live state and a `handoff-lost` flag), `incomingFindings(changeId)` (findings linked to a change), delivered with the context package at Start.
- Adapters: `PhaseExitCheck` for `nextPhase`, `ReviewFindings` for the Define and Plan gates, `UnitReviews` for unit status.

**Scope-decision requests**
- From: only the orchestrator opens a `scope-decision`, about a user's correction, with the options amend or new change.
- To: a main session may also open one about a review finding of its change, with the options fix here, new change, Shaping and skip; the application applies the answer to the finding.
- Reason: a valid finding no open change handles needs the user's decision, and the request kind already means "amend or open new work".
- Impact: non-breaking; the orchestrator's use is unchanged and `REQUEST_KINDS` does not change.

**Gate findings read**
- From: a gate read scenario lists a `rebutted` disposition.
- To: dispositions are exactly the five of `review-findings`; a rebuttal is evidence on a finding.
- Reason: align `requests` with the disposition set.
- Impact: non-breaking; the scenario wording only.

## Capabilities

### New Capabilities
- `review-findings`: review rounds, findings, verdicts, rebuttals, routing, dispositions, `review-clean`, the round cap, the finding decision, the list reads and the adapters for gates, unit status and phase exit.

### Modified Capabilities
- `requests`: options may require notes; a main session may open a finding-scoped `scope-decision`; the gate findings read names dispositions from the `review-findings` set.
- `change-lifecycle`: Start delivers the incoming findings of the change with its context package.
- `domain-contracts`: a new `reviews.changed` domain event (catalog of 48 types) and the `review` and `finding` identifier kinds.
- `composition-root`: the `reviews` migrations, the reviews service, and its adapters bound in place of the no-review stubs.

## Impact

- New package `packages/reviews` (`@livespec/reviews`) with its store tables and migrations, in-memory fakes and contract tests.
- `packages/requests`: finding-scoped `scope-decision` opening and an answer effect port.
- `packages/changes`: an incoming-findings source read at Start.
- Composition root: bind the `PhaseExitCheck`, `ReviewFindings` and `UnitReviews` adapters and the new service.
- Unblocks #40 (MCP tools: a batch tool to close findings is to be added there), #43, #46 and #55.
