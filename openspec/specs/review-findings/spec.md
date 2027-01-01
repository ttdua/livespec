# review-findings Specification

## Purpose

TBD

## Requirements

### Requirement: Reviews package
The repository SHALL contain the workspace package `@livespec/reviews` at `packages/reviews`, following the workspace package conventions, with a root entry (domain types and decisions, service, ports, migrations, SQLite repository, item source, adapters for the `PhaseExitCheck`, `ReviewFindings` and `UnitReviews` shapes), `@livespec/reviews/fakes` (in-memory repository and a fake of every port) and `@livespec/reviews/testing` (repository contract suite). Its runtime dependencies MUST be only `@livespec/contracts`, `@livespec/references`, `@livespec/store`, `kysely` and `valibot`; it MUST NOT import `@livespec/changes`, `@livespec/requests`, `@livespec/units`, `@livespec/shapings` or `@livespec/di`. Modules under `packages/reviews/src/domain/` MUST import only `@livespec/contracts` and other domain modules, and MUST NOT read the clock, generate ids or random values, hash, or call Bun or process APIs. Repository tests MUST enforce both rules.

#### Scenario: Entries resolve
- **WHEN** the repository tests import the root, `fakes` and `testing` entries
- **THEN** each import succeeds and the package declares no runtime dependency outside the five allowed

#### Scenario: Domain stays pure
- **WHEN** the repository guard scans `packages/reviews/src/domain/`
- **THEN** it finds no other import and no use of `Date.now()`, `new Date()`, `Math.random()`, `crypto.`, `Bun.` or `process.`

### Requirement: Review rounds at HEAD
`openRound` SHALL take a change id, a subject (the whole change, or one unit of the change), an optional persona name, the reviewer session id and an `advisory` flag, and SHALL open a round in the change's current phase id, kind and iteration (read through the `ChangeFacts` port), at the change branch head read through the `ChangeHeads` port, numbered 1 plus the rounds already run for the same subject key: the change, the phase id, the unit and the persona, across iterations of the phase. It MUST be refused, checked in this order, with `invalid-round` when the input is invalid, `change-not-active` when the change is not started or is closed, `unknown-unit` when the unit is not a unit of the change, then the refusals of "Re-review after every finding is closed" and "Review-round cap". The core MUST NOT open a round on its own; which reviews run is the caller's choice from the pinned pack.

#### Scenario: Round pinned to the head
- **WHEN** a whole-change round is opened for a change in `review` iteration 1 whose branch head is `abc1`
- **THEN** round 1 is open for that subject with reviewed sha `abc1` and phase `review` iteration 1

#### Scenario: Personas are separate subjects
- **WHEN** a whole-change round and a whole-change round with persona `security` are opened in the same phase iteration
- **THEN** both are round 1 of their own subject

#### Scenario: Closed change cannot be reviewed
- **WHEN** a round is opened for a merged change
- **THEN** the result is `change-not-active` and nothing is stored

#### Scenario: Invalid subject is refused
- **WHEN** a round is opened with an empty reviewer session, and another for unit `zz` that the change does not have
- **THEN** the results are `invalid-round` and `unknown-unit`, and nothing is stored

#### Scenario: Rounds count across iterations
- **WHEN** a change ran whole-change round 1 in `review` iteration 1, returned to `build` and entered `review` iteration 2, and a whole-change round is opened
- **THEN** it is round 2 of the same subject, in iteration 2

### Requirement: Submitting findings
`submitFindings` SHALL take an open round id and 1 to N findings, each with a severity (`critical`, `major`, `minor` or `nit`), a category (`defect`, `decision`, `out-of-scope` or `lowered-standards`), a non-empty title, a location (a repository-relative file path without a leading `/` or `..` segment, a leading `./` removed, with an optional line; or a reference that resolves in the project, whose current version is stored with the finding), non-empty evidence and a non-empty suggested fix. Each finding SHALL be validated and answered on its own: valid findings are stored with their routing proposal, invalid ones are reported with their index and field issues. It MAY be called any number of times while the round is open; a call on a completed or unknown round MUST be refused with `round-not-open` or `round-not-found`.

#### Scenario: Batch answered per item
- **WHEN** a call submits three findings and the second has an empty evidence
- **THEN** the first and third are stored, and the answer lists the second as refused with an issue at `evidence`

#### Scenario: Paths are normalised and bounded
- **WHEN** findings are submitted at `./src/a.ts`, `/etc/passwd` and `../x.ts`
- **THEN** the first is stored at `src/a.ts`, and the other two are refused with issues at `location.path`

#### Scenario: Submitting after completion is refused
- **WHEN** findings are submitted to a completed round
- **THEN** the result is `round-not-open` and nothing is stored

### Requirement: Finding routing
Every stored finding SHALL carry a routing proposal from a pure function of the finding, its round subject and the files of the change's units (not dropped, read through the `UnitFiles` port once per call), applied in this order: a `lowered-standards` finding SHALL have its severity raised to `critical` and continue as a defect; a `decision` finding → `question`; an `out-of-scope` finding → `follow-up`; a finding of a unit-subject round → `reopen-unit` for that unit; a defect whose file path equals a unit file, or starts with a unit file entry ending in `/` → `reopen-unit` for the first such unit in plan order; any other finding → `fix-here`. Routing MUST NOT close a finding.

#### Scenario: Each finding kind routes by the rules
- **WHEN** findings are submitted to a whole-change round with categories `defect` at a file of unit `api`, `decision`, `out-of-scope`, `lowered-standards` (severity `minor`) at no unit's file, and `defect` at no unit's file
- **THEN** their proposals are `reopen-unit` `api`, `question`, `follow-up`, `fix-here` with severity `critical`, and `fix-here`, and every finding is open

#### Scenario: Unit round findings route to their unit
- **WHEN** a unit-subject round of unit `form` receives a `defect` at a file of unit `api`, and a `decision` finding
- **THEN** the defect is proposed `reopen-unit` `form` and the decision finding `question`

#### Scenario: Directory entry matches
- **WHEN** unit `ui` lists `apps/web/src/routes/` and a defect is at `apps/web/src/routes/+page.svelte`
- **THEN** its proposal is `reopen-unit` `ui`

### Requirement: Verifier verdicts and rebuttals
`submitVerdicts` SHALL take the verifier session and 1 to N verdicts, each a finding id, a verdict `confirmed`, `refuted` or `unclear` (the verifier could not check the finding) and a non-empty reason, SHALL validate and answer each item on its own, and MAY be called any number of times; a later verdict on a finding SHALL replace the earlier one and the history SHALL be kept. A `refuted` finding SHALL be shown as `disputed`; an `unclear` one MUST NOT. `rebutFindings` SHALL record 1 to N rebuttals, each a finding id and non-empty evidence, answered per item. Neither a verdict nor a rebuttal SHALL close a finding. A verdict item with an empty reason or an unknown verdict MUST be refused with `invalid-verdict` and a rebuttal with empty evidence with `invalid-rebuttal`; a verdict or a rebuttal item on an unknown finding MUST be refused with `finding-not-found`, and on a closed finding with `finding-closed`; the other items of the call are still recorded.

#### Scenario: Refuted finding stays open
- **WHEN** a verifier refutes finding `f1` with reason "covered by guard at line 12"
- **THEN** `f1` is shown `disputed` with that reason and is still open

#### Scenario: Finding that could not be checked
- **WHEN** a verifier submits `unclear` for finding `f1` with reason "the build may not write to gen/"
- **THEN** `f1` shows the verdict `unclear` with that reason, is still open and is not `disputed`

#### Scenario: Verdicts in one batch
- **WHEN** a verifier submits verdicts confirming `f1`, refuting `f2` with a reason, and one for unknown finding `f9`
- **THEN** `f1` is confirmed, `f2` is `disputed`, the answer lists `f9` as refused with `finding-not-found`, and all three findings that exist are still open

#### Scenario: Later verdict replaces the earlier one
- **WHEN** `f1` is refuted and then confirmed by another verifier
- **THEN** `f1` shows the confirmed verdict, is no longer `disputed`, and `listFindings` keeps both verdicts in order

#### Scenario: Rebuttal is evidence only
- **WHEN** the main agent rebuts `f1` and `f2`, and `f2` does not exist
- **THEN** `f1` holds the rebuttal and is still open, and `f2` is refused with `finding-not-found`

### Requirement: Completing a review
`completeReview` SHALL take an open round id and an optional one-line summary, SHALL complete the round with no verdict, and SHALL publish `review.finished` with the round's change id, its unit id only when the subject is a unit, its phase kind, its persona when set, its round number and the number of findings stored in the round. A completed round MUST NOT accept findings and MUST NOT be completed again (`round-not-open`).

#### Scenario: Unit review event
- **WHEN** a unit-subject round with two findings is completed
- **THEN** one `review.finished` is published with the change id, that unit id, the phase kind, round 1 and findings 2

#### Scenario: Whole-change review event
- **WHEN** a whole-change round with no findings is completed
- **THEN** `review.finished` has no `unitId` and findings 0, and the round is clean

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

### Requirement: Re-review after every finding is closed
Opening round N+1 of a subject key MUST be refused with `round-open` while round N is open, and with `previous-round-open-findings` listing them while any finding of round N is open. A completed round with no findings is clean and does not block. A cancelled round does not block by itself, but its open findings do.

#### Scenario: A minor finding blocks the next round
- **WHEN** round 1 has one closed `major` and one open `nit` finding and round 2 is opened
- **THEN** the result is `previous-round-open-findings` listing the `nit`

#### Scenario: Cancelled round lets the next one open
- **WHEN** round 1 is cancelled with no finding and a round is opened for the same subject
- **THEN** round 2 opens

#### Scenario: Findings of a cancelled round still block
- **WHEN** round 1 is cancelled with one open finding and a round is opened for the same subject
- **THEN** the result is `previous-round-open-findings` listing it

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

### Requirement: Review clean check
For the change's current phase, the review state SHALL be clean when every round of the phase id, in any iteration, is completed or cancelled and every finding of those rounds is closed. When the phase lists the `review-clean` check it MUST also require a completed whole-change round in the current iteration, and that the latest whole-change and persona round of every subject key was opened at the change's current branch head; cancelled rounds are left out of both. A phase in which no round ran SHALL be clean unless it lists `review-clean`.

#### Scenario: New commit makes the review stale
- **WHEN** the latest whole-change round of `review` was clean at `abc1` and a commit moves the head to `abc2`
- **THEN** the review is not clean with issue `review-stale` until a new round opens at `abc2` and is clean

#### Scenario: Findings of an earlier iteration still count
- **WHEN** a change returned from `review` iteration 1, with one open finding, to `build` and entered `review` iteration 2
- **THEN** the open finding of iteration 1 is still reported until it is closed

#### Scenario: Cancelled review is not a review
- **WHEN** the only whole-change round of a phase that lists `review-clean` is cancelled
- **THEN** the review is not clean with issue `review-missing`

### Requirement: Phase exit check
The package SHALL provide a `PhaseExitCheck` adapter with source `reviews` that, for the change and its current phase, reports `open-finding` for every open finding of the phase id in any iteration (with the finding as subject), `review-open` for every open round, and, when the phase lists `review-clean`, `review-missing` and `review-stale` as in "Review clean check". A phase where no review ran and that does not list `review-clean` MUST report no issue. Findings of other phase ids MUST NOT be reported by this check; they stay open and listed by `listFindings`.

#### Scenario: Spec review findings block define
- **WHEN** a change in `define` has a completed spec-review round with one open `minor` finding
- **THEN** the exit check reports one `open-finding` for it

#### Scenario: A phase without a review is not blocked
- **WHEN** a change in `plan` of a pack that runs no plan review is checked
- **THEN** the exit check reports no issue

### Requirement: Gate and unit adapters
The package SHALL provide a `ReviewFindings` adapter whose `ofPhase` returns `ran` true when that change's phase id has a round that is not cancelled or a finding, and every finding of the phase id's rounds in any iteration, cancelled rounds included, with its id, title, severity, `open` flag and disposition kind (`fixed`, `rejected`, `moved-to-change`, `new-change` or `needs-shaping`) when closed, plus one open entry with id `round:<round id>`, title `Review in progress` and severity `major` for every round still open (the phase id determines the review; the `review` argument is not used); and a `UnitReviews` adapter whose `ofChange` returns, per unit with a unit-subject round or a finding routed to it, `latestClean` of its latest unit-subject round that is not cancelled (false while it is open or has an open finding, undefined when none; unit rounds are not checked against the head) and `openFindings`, the open findings of its unit-subject rounds plus the open findings routed `reopen-unit` to it.

#### Scenario: Gate sees dispositions
- **WHEN** a plan-review round has one finding closed `fixed` and one closed `rejected`
- **THEN** `ofPhase` returns `ran` true and both findings with those dispositions and `open` false

#### Scenario: A running review blocks the gate
- **WHEN** a spec-review round is open with no finding yet
- **THEN** `ofPhase` returns `ran` true and one open `round:` entry

#### Scenario: Open unit round is not clean
- **WHEN** the latest unit-subject round of `api` is open
- **THEN** `ofChange` reports `api` with `latestClean` false

#### Scenario: Whole-change finding reopens the unit
- **WHEN** a whole-change finding is routed `reopen-unit` to unit `api` and is open
- **THEN** `ofChange` reports `api` with `openFindings` 1

#### Scenario: Cancelled unit round leaves the earlier result
- **WHEN** unit `api`'s round 1 is clean and its round 2 is cancelled with no finding
- **THEN** `ofChange` reports `api` with `latestClean` true

### Requirement: Findings list read
`listFindings(changeId)` SHALL return, in one call with a fixed number of queries, every round of the change (phase, iteration, subject, persona, reviewed sha, advisory, state, summary) with its findings, each with its routing proposal, verdicts (the latest first, `disputed` when it is refuted), rebuttals, pending decision, the user's decision choice and disposition with its reason and target. An unknown change returns an empty list.

#### Scenario: One read for the Ship gate
- **WHEN** a change has two rounds with three findings, one disputed and one rebutted
- **THEN** `listFindings` returns both rounds and the three findings with their verdicts and rebuttals, using the same number of queries as for a change with one finding, and an unknown change returns an empty list

### Requirement: Deferred findings read
`listDeferredFindings(projectId)` SHALL return every finding of the project closed `moved-to-change`, `new-change` or `needs-shaping` whose target work is not finished, each with its origin change, title, severity, reason and target, and the target's current state read live through the `ChangeFacts` and `ShapingFacts` ports (for a change: name, stage, derived status, phase and priority; for a Shaping: title and derived status, and after approval the changes it created). A finding SHALL be listed until its target change is merged, or, for a Shaping, until every change it created is closed and at least one is merged. It SHALL be flagged `handoff-lost` when the target change is abandoned or no longer known, the Shaping is declined or no longer known, or every change the approved Shaping created is abandoned; a finding whose target is not known MUST still be listed. The read MUST use a fixed number of queries and one call per facts port.

#### Scenario: Who owns it and when
- **WHEN** `f1` was moved to running change `c9` in `build`, and `f2` went to a Shaping that is `discussing`
- **THEN** the read lists `f1` with `c9`'s status and phase and `f2` with the Shaping's status

#### Scenario: Lost hand-off is flagged
- **WHEN** change `c9` is abandoned
- **THEN** `f1` is listed with `handoff-lost`, and the origin change's exit check is unchanged

#### Scenario: Shaping outcomes
- **WHEN** the Shaping of `f2` is approved and creates changes `c11` and `c12`; then `c11` is merged and `c12` abandoned; and another Shaping of `f3` is declined
- **THEN** after approval `f2` is listed with `c11` and `c12` and their states; after `c11` is merged and `c12` abandoned `f2` is no longer listed; and `f3` is listed with `handoff-lost`

#### Scenario: Unknown target is listed as lost
- **WHEN** the change facts no longer know the target change of `f1`
- **THEN** `f1` is listed with `handoff-lost`

#### Scenario: Merged target drops the row
- **WHEN** `c9` is merged
- **THEN** `f1` is no longer listed

### Requirement: Incoming findings
`incomingFindings(changeId)` SHALL list every finding closed `moved-to-change` or `new-change` with that change as target, with its origin change, title, severity, location, evidence, suggested fix and reason. A finding SHALL reach the main session of its target change once: in that session's context Input (see `change-lifecycle` "Main session") or as one handoff Input, a `signal` with key `finding:<finding id>:handoff`, so that it does not end the wait after an interrupt, never both and never neither. The transaction that records the disposition SHALL store one outbox effect `reviews.handoff` for the finding, which the effects dispatcher retries; a failure MUST NOT undo the disposition. The effect SHALL enqueue the handoff when the target's main session has its context Input and neither that nor a handoff holds the finding, and SHALL be done without an Input when the target is closed, gone or not started, or when its main session has no context Input yet. After a main session was given its context, the service SHALL check every incoming finding of the change the same way, so that a finding recorded meanwhile is handed over.

#### Scenario: A new change gets the finding once
- **WHEN** a decision creates not-started change `c12` for `f1` and `c12` is started
- **THEN** `f1` appears once in `c12`'s context Input, its context package summary holds only the title and reasons, and no handoff Input is enqueued

#### Scenario: Target started before the disposition is recorded
- **WHEN** the effect created `c12` for `f1`, the user started `c12`, and the effect then records `new-change`
- **THEN** `c12`'s main session receives one handoff Input for `f1`

#### Scenario: Failed handoff keeps the disposition
- **WHEN** the handoff fake fails once for `f1` moved to started change `c9`, and the effects run again after the retry delay
- **THEN** `f1` stays closed `moved-to-change` and `c9`'s main session received one handoff Input

#### Scenario: Linked to a running change
- **WHEN** `f1` is moved to started change `c9` whose main session is `s-9`
- **THEN** the handoff fake received one Input for `s-9` with key `finding:f1:handoff`, and `incomingFindings(c9)` lists `f1`

#### Scenario: Context Input is found in one query
- **WHEN** the project has 20 Inputs of other sessions and the port is asked what the main session of `c9` holds, before and after its context Input is enqueued
- **THEN** it answers no context and then the context, each with exactly one query on the Inputs

#### Scenario: Stop right after the disposition
- **WHEN** `f1` is moved to started change `c9` and the app stops before any effect runs, and starts again
- **THEN** `c9`'s main session receives one handoff Input for `f1`

#### Scenario: Finding recorded while the context is written
- **WHEN** `c9` is started, its incoming findings are read, `f1` is then moved to `c9` and its effect runs before the context Input is stored
- **THEN** `c9`'s main session receives `f1` once

#### Scenario: Successor learns of an earlier finding once
- **WHEN** `s-9` has read the handoff of `f1` and is replaced by `s-10`
- **THEN** `s-10` holds `f1` in its context Input and receives no handoff for it

#### Scenario: Closed or removed target
- **WHEN** `c9` is merged, or its project removed, before the effect of `f1` runs
- **THEN** the effect is done and no Input is enqueued

#### Scenario: Handoff to an interrupted session
- **WHEN** `c9`'s main session waits after an interrupt and `f1` is moved to `c9`
- **THEN** the session holds the handoff and starts no turn

#### Scenario: Another text names the finding
- **WHEN** the notes in `c9`'s context mention the id of `f1`, which is moved to `c9` later
- **THEN** `c9`'s main session receives the handoff of `f1`

### Requirement: Finding reference items
The package SHALL provide an item source for the references index that, on `reviews.changed`, upserts one `finding` item per finding of the change at the finding's own item version, which the service raises only when the finding's title or indexed text changes (a write that changes nothing in the item MUST NOT raise its version), with its title, its text (location, evidence, fix, disposition) and `open` set while it has no disposition, so a `finding` reference resolves as request evidence and in `read_item`.

#### Scenario: Finding resolves as evidence
- **WHEN** a finding is submitted and the projector runs
- **THEN** the references index holds a `finding` item with its title and `open` true

#### Scenario: Unrelated writes do not stale a decision
- **WHEN** a decision request citing `f1` is open and another finding of the same change is submitted
- **THEN** the `f1` item keeps its version and the request's content version is unchanged

### Requirement: Reviews changed event
Every transaction that writes rounds, findings, verdicts, rebuttals, decisions or dispositions SHALL raise the change's review version and publish `reviews.changed` with the change id and that version after commit.

#### Scenario: Write publishes the version
- **WHEN** findings are submitted to a round of change `c1`
- **THEN** one `reviews.changed` with `c1` and the new version is published after commit

### Requirement: Reviews persistence and tracing
Rounds, findings, verdicts, rebuttals, decisions and dispositions SHALL be stored in the `reviews` module migrations; each command SHALL run in one store transaction with events published after commit, and SHALL record a span `reviews.<command>` with the change id through the `Tracer` port. The in-memory fake repository and the SQLite repository MUST pass the same repository contract suite.

#### Scenario: Both repositories pass the contract
- **WHEN** the repository contract suite runs against the SQLite and the in-memory repositories
- **THEN** both pass

### Requirement: Input limits
Every batch command (`submitFindings`, `submitVerdicts`, `rebutFindings`, `closeFindings`) MUST refuse a call with more than 100 items with `batch-too-large`, storing nothing. A finding title MUST be at most 300 characters; evidence, suggested fix, verdict reason, rebuttal evidence and disposition reason at most 20 000 characters; a file path at most 1 000 characters and MUST NOT contain `\`, an empty segment (`//`) or a NUL character; a longer or invalid value MUST be refused for its item with an issue at its field. `closeFindings` SHALL gather the fix evidence of its items one after another.

#### Scenario: Oversized batch is refused
- **WHEN** 101 findings are submitted in one call
- **THEN** the result is `batch-too-large` and nothing is stored

#### Scenario: Oversized and unsafe fields are refused per item
- **WHEN** findings are submitted with a 301-character title, a path `src\a.ts`, a path `src//a.ts`, and one valid finding
- **THEN** the valid finding is stored, and the others are refused with issues at `title`, `location.path` and `location.path`

### Requirement: Cancelling a round
`cancelRound` SHALL take an open round id and a one-line reason, and move the round to `cancelled` with the reason as its summary and the clock time. It SHALL raise the review version and publish `reviews.changed`, and MUST NOT publish `review.finished`. Findings already stored in the round SHALL stay open. A cancelled round MUST refuse findings, completion and a second cancel with `round-not-open`; an unknown round with `round-not-found`.

#### Scenario: Round cancelled
- **WHEN** an open round with one finding is cancelled with reason "the reviewer stopped"
- **THEN** it is `cancelled` with that summary, the finding is still open, `reviews.changed` is published and `review.finished` is not

#### Scenario: Cancelled round is closed for good
- **WHEN** findings are submitted to a cancelled round, and it is completed
- **THEN** both results are `round-not-open`

### Requirement: Findings report inside a caller's transaction
The package SHALL export the report of the `ReviewFindings` adapter through a caller's unit of work, reading only through it, with the same content as "Gate and unit adapters".

#### Scenario: Unit sees a finding of its own transaction
- **WHEN** a caller's unit stores a finding of a plan review and then reads the report of that phase through the unit
- **THEN** the report lists the finding as open

#### Scenario: Same report as the adapter
- **WHEN** the report of a phase with a closed finding and a running round is read through a unit and through the adapter
- **THEN** both give the same report
