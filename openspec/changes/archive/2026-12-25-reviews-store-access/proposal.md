## Why

Three `reviews` commands write a request before or after their own transaction, on the same store. After a crash or a failure, a request can wait for the user although no decision or review budget knows it, or although its finding is already fixed; the last case is never repaired. Rule R3 of `docs/design/workbench/30-platform.md` §7 forbids this, and since #246 the `requests` package has the operations to follow it. The handoff check of `reviews` also lists every Input of a project to find one by its key (merged from #236).

## What Changes

**Opening a round over the cap**
- From: the Stuck request is opened after the deciding transaction, and its id is stored in a third step.
- To: the request and its id on the budget commit together or not at all.
- Reason: a crash left a request the budget did not know.
- Impact: non-breaking; same result and request.

**Requesting a finding decision**
- From: the request is opened, then the pending decision is stored.
- To: the finding is checked first, then both are written together.
- Reason: a refused or failed store left an orphan request.
- Impact: non-breaking; same result and request.

**Closing a finding as `fixed` while its decision is pending**
- From: the request is withdrawn after commit; a failure is only logged.
- To: the request is withdrawn together with the disposition. When the withdrawal fails, the `closeFindings` call fails and closes nothing, and it can be repeated.
- Reason: a fixed finding could keep asking the user, with nothing to repair it.
- Impact: a failed withdrawal now fails the call instead of logging `withdraw-failed`. A request that is already answered or withdrawn, or is not stored, is left alone.

**Reading an Input by its key**
- New read on the Input queue of `@livespec/inputs`. The handoff check uses it and runs one query, whatever the number of Inputs in the project.

**Leftovers of #246**
- The `composition-root` spec no longer says that units and reviews open these requests through the requests service.
- Two existing tests assert more of the specified behaviour.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `review-findings`: "Review-round cap", "Finding decision request" and "Closing findings" require one transaction with the request; one scenario of "Applying a finding decision" is reworded, because the withdrawal no longer goes through the decision port. "Incoming findings" requires the handoff check to find the context Input by its key.
- `inputs`: adds reading an Input by its idempotency key.
- `composition-root`: "Composition root" names the in-transaction operations of the requests module for units and reviews.

## Impact

- Code: `packages/reviews` (ports, commands, fakes), `packages/inputs` (queue and repository), and the adapters in `apps/web/src/lib/server/composition/`.
- Public API: `@livespec/inputs` gains a read; the ports `ReviewRequests` and `FindingDecisions` of `@livespec/reviews` change shape. Their only implementations are in the composition root and the package's fakes.
- Docs: the §7 rules and table in `docs/design/workbench/30-platform.md`.
- No schema, migration, dependency, remote function or screen changes. No user journey is added, because no user-facing scenario changes.
