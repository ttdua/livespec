## Context

`brainstorm.md` holds the agreed behaviour. This document covers how to build it.

Constraints found in the code:

- The store has one SQLite connection. Reading or writing through the outer `db` inside a transaction deadlocks, so `RequestsService.open` and `withdraw` cannot be called there.
- `reviews` must not import `requests` (package guard). It reaches it through ports whose adapters live in the composition root.
- `runWrite` is the only path that writes rounds, findings and budgets. It prepares outside the transaction, decides and saves inside it, and publishes after commit.
- A refusal returned from the work still commits, so nothing may be opened before the last check.

A throwaway test on the real wiring reproduced all three problems by failing one insert on either side. In the withdrawal case the repeated call answers `finding-closed` and the request keeps waiting.

## Goals / Non-Goals

**Goals:**
- One transaction for a review command and its requests, without a new package dependency or a type assertion.
- `runWrite` stays the single write path.

**Non-Goals:**
- Changing `RequestsService.withdraw`, which the development fixtures still use.
- Moving the retry of a failed answer (`attachReviewsLifecycle`) to the port: its transaction only enqueues an effect and touches no request.

## Decisions

### D1. The request port opens the transaction (public)

`ReviewRequests` gets `transact(work)`. The composition adapter opens the transaction on the whole app database and hands the work a `ReviewRequestOpener` bound to it. `runWrite` runs every command through it. This is the shape `UnitRequests` and `StuckRequests` have since #246, and it is known to type-check.

- **Alternative: pass the unit to each port method.** The unit type only knows the tables of `reviews`, so the adapter would need a type assertion.
- **Alternative: generic deps**, as `shapings` has. The type parameter would spread to every function that takes `deps`.

### D2. One opener for both kinds of request (public)

`ReviewRequestOpener` has `raiseStuck`, `openDecision` and `withdrawDecision`. `FindingDecisions` keeps only `answered`, which is a read outside any transaction, and `ReviewRequests` keeps `stuckAnswer` for the same reason.

- **Alternative: two ports that each open a transaction.** `runWrite` can only run through one of them.

### D3. Over-cap opening: decide, raise and save in the same work

When the decision is to raise, the work opens the request and saves the budget with its id. It returns a value, not a refusal, and `openRound` turns that value into `review-rounds-exhausted` after commit. The existing budget comparison stays: when another opener moved the budget, the attempt is stale, is prepared again and finds that opener's request.

### D4. The decision is made entirely inside the transaction

`requestFindingDecision` needs no outside fact: the finding, its round, the change and its main session are all in the store. The work reads the finding, refuses, computes the decision number, opens the request and stores the decision. The first read outside the transaction and its stale check go away.

### D5. Evidence is read in the transaction, not resolved

The request cites the finding at the item version read in the transaction, and the change at the version read there. This is what the `requests` spec demands of requests opened inside a caller's transaction. `decision-unavailable` remains for a change that is not started and for content the requests module refuses.

### D6. Withdrawal inside the work

`closeFindings` updates its findings, then withdraws the pending requests of those closed `fixed`. The decision itself stays `pending` on the finding until `request.withdrawn` is handled, as today. Marking it withdrawn in the transaction would be wrong when the user has already answered and the answer is not recorded yet.

### D7. `byKey` on the Input queue (public)

`InputQueue.byKey(key)` answers the stored Input or `undefined`, in the span `inputs.by-key`. An absent key is a normal answer here, so it is not an error result as in `get`. It needs no project, because keys are unique in the whole store. `contextDelivered` then no longer reads the change first: the key already names it.

### D8. Failures are tested at two levels

Package tests use a fake whose `transact` runs a real transaction and forgets what it recorded when the work throws. Composition tests run the real wiring on SQLite and force a failure with a trigger on either side.

## Risks / Trade-offs

- [One failing withdrawal fails a whole `closeFindings` batch] → Agreed in `brainstorm.md`. Nothing is stored, so the same call can be repeated. An answered, withdrawn or unknown request is not a failure.
- [A later command opens a request and then refuses, committing the request] → The rule is on the port's doc comment, and refusal tests assert that nothing was opened.
- [`request.withdrawn` is now published in the same batch, before `reviews.changed`. Its handler records the withdrawal and publishes a higher review version first] → No subscriber of `reviews.changed` compares versions; they read the current state. The index projector runs inside the transaction and is not affected.
- [A request orphaned by an earlier crash may already be answered when the command is repeated] → The key returns that request and the decision is stored as pending; `resumeDecisions` records the answer, but it runs at app start or after another answer failed to apply, so the finding can stay `decision-pending` until a restart, as today.
- [A request left waiting by an earlier crash of `closeFindings` is not repaired: repeating the call answers `finding-closed`] → `brainstorm.md` says a repeated command picks up every such request, but that holds only for the two commands that open one. The user can still answer the request; the answer is recorded on the finding and changes nothing else. Closing the change withdraws it. The repair is tracked in #419.
