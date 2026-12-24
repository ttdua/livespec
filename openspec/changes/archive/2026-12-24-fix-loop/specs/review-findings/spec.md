## ADDED Requirements

### Requirement: Cancelling a round
`cancelRound` SHALL take an open round id and a one-line reason, and move the round to `cancelled` with the reason as its summary and the clock time. It SHALL raise the review version and publish `reviews.changed`, and MUST NOT publish `review.finished`. Findings already stored in the round SHALL stay open. A cancelled round MUST refuse findings, completion and a second cancel with `round-not-open`; an unknown round with `round-not-found`.

#### Scenario: Round cancelled
- **WHEN** an open round with one finding is cancelled with reason "the reviewer stopped"
- **THEN** it is `cancelled` with that summary, the finding is still open, `reviews.changed` is published and `review.finished` is not

#### Scenario: Cancelled round is closed for good
- **WHEN** findings are submitted to a cancelled round, and it is completed
- **THEN** both results are `round-not-open`

## MODIFIED Requirements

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
The cap per subject key SHALL be the pinned pack's `loops.review_rounds` read through the `ReviewLimits` port, or 3. A cancelled round MUST NOT count. Opening a round beyond the cap since the subject's last allowing answer MUST NOT open it: it SHALL raise a Stuck request through the `ReviewRequests` port and return `review-rounds-exhausted` with the request id; while that request is pending, opening again SHALL return the same id. When that request is answered `continue`, the next round SHALL open and the count SHALL restart; after any other answer or a withdrawal the subject MUST stay at the cap, and the next opening SHALL raise a new Stuck request (key `<subject key>:<round count>:<n>`, `n` counting the earlier ones).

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
