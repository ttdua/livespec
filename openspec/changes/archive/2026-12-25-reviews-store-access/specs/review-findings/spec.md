## MODIFIED Requirements

### Requirement: Closing findings
`closeFindings` SHALL record 1 to N dispositions, each answered on its own, and every finding SHALL be closed by exactly one disposition, whatever its severity, its routing or the reviewer's advisory flag: `fixed` with evidence; `rejected` with a non-empty reason and an optional verification; `moved-to-change` with a target change and a non-empty reason. A `fixed` disposition of a finding with a file location MUST cite a commit for which the `FixEvidence` port reports a green finish receipt of a unit of the change whose unit head is that commit or a descendant of it, merged into the change branch, where the commit is not an ancestor of the sha the finding's round reviewed (code fixes always go through a unit: a reopened unit or an added fix unit); a finding with a reference location MUST cite a version of its spec item or plan unit that is later than the version stored when the finding was submitted and not later than the item's current version. A `moved-to-change` target MUST be a change of the same project, other than the finding's change, that is not closed. Dispositions `new-change` and `needs-shaping` MUST be refused in `closeFindings` with `user-decision-required`. Each item MUST be refused, checked in this order, with `finding-not-found`, `finding-closed`, `user-decision-required`, `invalid-disposition` (empty reason, missing evidence), `decision-pending` (a `rejected` or `moved-to-change` item while a finding decision is pending, or answered `new-change` or `shaping` and not yet recorded), `invalid-target` (a change of another project, or the finding's own change), `target-not-open` (a closed or unknown change) or `fix-not-verified`. A `fixed` item SHALL be accepted while a decision is pending, and SHALL withdraw the pending decision request in the transaction that stores the disposition. When that withdrawal fails, the call MUST fail, store no disposition of any item and publish nothing. A request that is already answered or withdrawn, or is not stored, SHALL be left as it is and MUST NOT stop the disposition. A disposition is final.

#### Scenario: Refusals per rule
- **WHEN** one call closes `f1` as `rejected` without a reason, `f2` as `moved-to-change` to a merged change, `f3` as `fixed` without evidence, and `f4` as `new-change`
- **THEN** the items are refused with `invalid-disposition`, `target-not-open`, `invalid-disposition` and `user-decision-required`, and all four findings are still open

#### Scenario: Bad link targets are refused
- **WHEN** `f1` of change `c1` is moved to an unknown change id, to `c1` itself, and to a change of another project
- **THEN** the items are refused with `target-not-open`, `invalid-target` and `invalid-target`, and `f1` is still open

#### Scenario: Fixed needs a green Verify after the commit
- **WHEN** `f1` at `src/a.ts:3` is closed `fixed` with commit `c2`, and the fix evidence fake reports green merged receipts only for unit heads before `c2`
- **THEN** the item is refused with `fix-not-verified`; a commit that is an ancestor of the round's reviewed sha, or that no unit receipt covers (a commit made directly on the change branch), is refused the same way; after the fake reports a green merged receipt whose unit head descends from `c2`, the same call closes `f1` as `fixed`

#### Scenario: Revised spec item fixes a spec finding
- **WHEN** a spec-review finding at requirement `r-3`, version 2 when the finding was submitted, is closed `fixed` citing `r-3` at version 2, and then at version 3
- **THEN** the first item is refused with `fix-not-verified` and the second closes it

#### Scenario: Advisory reviewer findings must be closed
- **WHEN** a round of an advisory reviewer has one open `nit` finding
- **THEN** the finding counts as open for the round, the exit check and the next round

#### Scenario: Linked to an open change without approval
- **WHEN** `f1` is closed `moved-to-change` to open change `c9` with reason "c9 rewrites the limiter"
- **THEN** `f1` is closed with that target and reason, no request is opened, and `incomingFindings(c9)` lists `f1`

#### Scenario: Failed withdrawal closes nothing
- **WHEN** `f1`, with a pending decision, and `f2` are closed `fixed` in one call and withdrawing the request of `f1` fails
- **THEN** the call fails, both findings are open, the request is still waiting and no event is published; once the withdrawal succeeds again, the same call closes both and withdraws the request

#### Scenario: Failed disposition keeps the request
- **WHEN** `f1` is closed `fixed` while its decision is pending and storing the review write fails
- **THEN** the call fails, `f1` is open and its request is still waiting

#### Scenario: Fixed after the user answered
- **WHEN** the user answered the decision request of `f1`, the answer is not recorded on `f1` yet, and `f1` is closed `fixed`
- **THEN** `f1` is closed `fixed` and the request keeps its answer

### Requirement: Finding decision request
`requestFindingDecision` SHALL take an open finding, a non-empty reason why it is not fixed in the change, a proposed change name (kebab-case), a Shaping title, a consequence for each of the options `fix-here`, `new-change`, `shaping` and `skip`, and an optional recommended option, and SHALL open through the `ReviewRequests` port one blocking `scope-decision` request about the finding's change, asked by the change's main session, citing the finding and the change, with ask `Finding: <title>`, why now the given reason, if-not-answered "the finding stays open and blocks the phase", the four options with the labels `Fix in this change`, `New change`, `Open a Shaping` and `Skip` and the given consequences, `skip` requiring notes, idempotent per finding and decision number. A pending decision ends only when the request is answered or withdrawn. When the change has no stored main session, the request SHALL be opened without an asker. The finding SHALL store the request id and MUST stay open. A second call while a decision is pending MUST be refused with `decision-pending`; a call on a closed finding with `finding-closed`. The request and the pending decision SHALL commit in one transaction or not at all, and the finding MUST be checked in that transaction before the request is opened, so a refused or failed call leaves no request.

#### Scenario: Unhandled finding goes to the user
- **WHEN** the main agent asks for a decision on open finding `f1` with reason "outside the rate-limit scope"
- **THEN** one `scope-decision` request with options `fix-here`, `new-change`, `shaping` and `skip` cites `f1`, and `f1` is open with that request pending

#### Scenario: Pending decision is not repeated
- **WHEN** a decision is requested again for `f1` while the first is unanswered
- **THEN** the result is `decision-pending`

#### Scenario: Failed decision leaves no request
- **WHEN** a decision is requested for `f1` and storing the review write fails
- **THEN** the call fails, no request is waiting, `f1` has no pending decision and no event is published; once the write succeeds again, the same call opens one request

#### Scenario: Failed request leaves no decision
- **WHEN** a decision is requested for `f1` and storing the request fails
- **THEN** the call fails, and `f1` has no pending decision

#### Scenario: Orphaned decision request is taken over
- **WHEN** an earlier crash left an open request with the key `finding:f1:decision:1` that `f1` does not know, and a decision is requested for `f1`
- **THEN** `f1` stores the id of that request and no second request is opened

#### Scenario: Refused decision opens nothing
- **WHEN** a decision is requested for a finding that is closed
- **THEN** the result is `finding-closed` and no request is opened

### Requirement: Applying a finding decision
When a finding decision request is answered, the service SHALL apply the option: `fix-here` SHALL record the user's choice and set its routing proposal to `reopen-unit` when its file is in a unit's files and `fix-here` otherwise, and the finding stays open until it is closed `fixed` (the fix work itself belongs to the fix loop); `skip` SHALL close the finding `rejected` with the user's notes as the reason; `new-change` SHALL create, through the `FollowUpWork` port with key `finding:<finding id>`, a not-started change with the proposed name, `dependsOn` the finding's change while it is open or `followUpOf` it once closed, and a context package whose summary holds the finding's title and both reasons and whose references hold the finding reference `ref:finding/<finding id>@<item version>` (the finding itself reaches it as an incoming finding), then close the finding `new-change` with that change; `shaping` SHALL open, with the same key, a Shaping with the proposed title and a `reference` source with that finding reference carrying the finding text, then close the finding `needs-shaping` with that Shaping. Every disposition reason SHALL hold the agent's reason and the user's notes when given. The answer SHALL be recorded on the finding in one transaction that also enqueues an outbox effect to create the change or Shaping and record the disposition, retried by the effects dispatcher until it succeeds. The effect SHALL re-read the finding first and create nothing when it is already closed. An answer to a decision whose finding is already closed SHALL be recorded and change nothing else. A withdrawn request SHALL clear the pending decision and leave the finding open. When applying an answer fails, the handler SHALL retry it up to 3 times and log the failure; an answer still not applied SHALL be applied by `resumeDecisions`, which runs at app start and again whenever the effects dispatcher runs, recording every answered decision the event handler missed, read through the `FindingDecisions` port; applying twice MUST create nothing new.

#### Scenario: New change from the user's choice
- **WHEN** the user answers `new-change` on the decision for `f1` of open change `c1`
- **THEN** the follow-up fake received one change with `dependsOn` `c1` and `f1` in its context, and `f1` is closed `new-change` with that change id

#### Scenario: Skip is a deliberate full skip
- **WHEN** the user answers `skip` with notes "accepted risk for v1"
- **THEN** `f1` is closed `rejected` with that reason, and no change or Shaping is created

#### Scenario: Fix here keeps the finding open
- **WHEN** the user answers `fix-here`
- **THEN** `f1` is open with the user's choice recorded and no pending decision

#### Scenario: Crash before recording is recovered
- **WHEN** the follow-up fake created the change but the disposition was not recorded, and the effect runs again and `resumeDecisions` runs twice
- **THEN** `f1` is closed `new-change` with that change, and the fake holds one change

#### Scenario: A failed creation is retried
- **WHEN** the follow-up fake answers `unavailable` for the Shaping of an answered decision once, then succeeds
- **THEN** `f1` stays open after the failure and is closed `needs-shaping` after the retry

#### Scenario: A failed answer is applied without a restart
- **WHEN** applying the `skip` answer of `f1` fails four times in the event handler, and the effects dispatcher then runs
- **THEN** `f1` is closed `rejected` with the user's notes, and a warning naming `f1` was logged

#### Scenario: Withdrawal leaves the finding open
- **WHEN** the decision request of `f1` is withdrawn
- **THEN** `f1` is open with no pending decision, and a new decision can be requested

#### Scenario: Fixed while the decision is pending
- **WHEN** `f1` is closed `fixed` while its decision is pending
- **THEN** that request is withdrawn, and `f1` stays `fixed`

#### Scenario: Answered decision guards the finding until recorded
- **WHEN** the user answered `shaping` for `f1`, the effect has not run, and the agent closes `f1` as `rejected`
- **THEN** the item is refused with `decision-pending`; when the effect then runs, `f1` is closed `needs-shaping`

#### Scenario: Effect on a closed finding creates nothing
- **WHEN** the user answered `new-change` for `f1`, `f1` is then closed `fixed`, and the effect runs
- **THEN** the follow-up fake holds no change and `f1` stays `fixed`

### Requirement: Review-round cap
The cap per subject key SHALL be the pinned pack's `loops.review_rounds` read through the `ReviewLimits` port, or 3. A cancelled round MUST NOT count. Opening a round beyond the cap since the subject's last allowing answer MUST NOT open it: it SHALL raise a Stuck request through the `ReviewRequests` port and return `review-rounds-exhausted` with the request id; while that request is pending, opening again SHALL return the same id. When that request is answered `continue`, the next round SHALL open and the count SHALL restart; after any other answer or a withdrawal the subject MUST stay at the cap, and the next opening SHALL raise a new Stuck request (key `<subject key>:<round count>:<n>`, `n` counting the earlier ones). The Stuck request and its id on the subject's budget SHALL commit in one transaction or not at all.

#### Scenario: Fourth round raises Stuck
- **WHEN** a subject of a pack without `review_rounds` has run three rounds, all clean, and a fourth is opened
- **THEN** the result is `review-rounds-exhausted` with a request id and no round is opened; opening again returns the same request id

#### Scenario: Continue restarts the budget
- **WHEN** that request is answered `continue` and the round is opened
- **THEN** round 4 opens

#### Scenario: Another answer keeps the cap
- **WHEN** that request is answered with another option and the round is opened
- **THEN** the result is `review-rounds-exhausted` with a new request id

#### Scenario: Cancelled round is not counted
- **WHEN** a subject with a cap of 3 has run two completed rounds and one cancelled round, all without open findings, and a round is opened
- **THEN** round 4 opens and no Stuck request is raised

#### Scenario: Failed budget leaves no Stuck request
- **WHEN** a round is opened over the cap and storing the budget fails
- **THEN** the call fails, no request is waiting and no event is published; once the write succeeds again, opening returns `review-rounds-exhausted` with the id of the only waiting request

#### Scenario: Failed Stuck request leaves the budget
- **WHEN** a round is opened over the cap and storing the request fails
- **THEN** the call fails and the subject's budget is unchanged

#### Scenario: Orphaned Stuck request is taken over
- **WHEN** an earlier crash left the Stuck request of a subject at its cap without its id on the budget, and a round is opened
- **THEN** the result is `review-rounds-exhausted` with the id of that request and no second request is opened

#### Scenario: Two openings over the cap
- **WHEN** two rounds of the same subject are opened over the cap at the same time
- **THEN** both results are `review-rounds-exhausted` with the same request id, and one Stuck request exists

### Requirement: Incoming findings
`incomingFindings(changeId)` SHALL list every finding closed `moved-to-change` or `new-change` with that change as target, with its origin change, title, severity, location, evidence, suggested fix and reason. A finding SHALL reach its target change's main session once: in the context Input (see `change-lifecycle` "Main session") when that Input is not yet enqueued when the disposition is recorded, and otherwise as one handoff Input. When the disposition is recorded and the `HandoffInputs` port reports the target's context Input enqueued, the service SHALL enqueue one `instruction` Input with the finding to that session through the `HandoffInputs` port with key `finding:<finding id>:handoff`; a failed enqueue MUST NOT undo the disposition and SHALL be logged. Whether the context Input is enqueued SHALL be read by that Input's key with one store query, whatever the number of Inputs in the project.

#### Scenario: A new change gets the finding once
- **WHEN** a decision creates not-started change `c12` for `f1` and `c12` is started
- **THEN** `f1` appears once in `c12`'s context Input, its context package summary holds only the title and reasons, and no handoff Input is enqueued

#### Scenario: Target started before the disposition is recorded
- **WHEN** the effect created `c12` for `f1`, the user started `c12`, and the effect then records `new-change`
- **THEN** `c12`'s main session receives one handoff Input for `f1`

#### Scenario: Failed handoff keeps the disposition
- **WHEN** the handoff fake fails for `f1` moved to started change `c9`
- **THEN** `f1` stays closed `moved-to-change` and a warning naming `f1` is logged

#### Scenario: Linked to a running change
- **WHEN** `f1` is moved to started change `c9` whose main session is `s-9`
- **THEN** the handoff fake received one Input for `s-9` with key `finding:f1:handoff`, and `incomingFindings(c9)` lists `f1`

#### Scenario: Context Input is found in one query
- **WHEN** the project has 20 other Inputs and the port is asked about change `c9` before and after the context Input of `c9` is enqueued
- **THEN** it answers no and then yes, each with exactly one store query
