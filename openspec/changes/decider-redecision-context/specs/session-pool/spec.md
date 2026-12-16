## ADDED Requirements

### Requirement: Effort request work context
Each effort request of the pool SHALL carry the session's role, current phase kind, stored work brief, work facts (from its stored work and priority, as at launch), risk signals and events since its creation. A change session's current phase kind SHALL be read through the change progress port at request time; a Shaping session, or a change with no current phase, SHALL send the stored phase kind without a warning.

#### Scenario: Milestone request carries the launch brief
- **WHEN** a change main session launched with work brief `B` in phase `define` receives a phase milestone after its change entered `build`
- **THEN** the effort request holds the same brief `B` as the launch request, role `main` and phase kind `build`

### Requirement: Effort request events
The pool SHALL send as `input` events the session's delivered Inputs (class, text, enqueue instant), except its context Input and the Inputs of the triggers it sends. A change session SHALL also send `attempt` and `review` events (round and outcome or findings) since its creation, from the change progress port. After those exclusions, Inputs and outcomes SHALL each send at most their latest 20 events, marked as cut when either left some out.

#### Scenario: Inputs are sent without the context and the batch
- **WHEN** a main session received its context Input, an `instruction` "keep the API stable", a queued undelivered `signal` and then a `chat`-triggered `instruction`, and that `chat` batch is decided
- **THEN** the effort request's `input` events hold only "keep the API stable"

#### Scenario: Outcomes since creation are sent
- **WHEN** a main session created at 10:00 of a change with a red attempt at 09:50, a red attempt at 10:20 (round 1) and a review with 3 findings at 10:30 receives a `ci-failed` trigger
- **THEN** the effort request's events hold the 10:20 attempt and the review with 3 findings, and not the 09:50 attempt

#### Scenario: Shaping session sends Inputs and no outcomes
- **WHEN** a `chat` batch of a Shaping session that received its context Input (key `shaping:<id>:context:<session id>`) and then one `answer` is decided
- **THEN** the change progress port is not called, the request holds the stored phase kind, and its events hold that `answer` only

#### Scenario: Sources are bounded with a flag
- **WHEN** a main session's change has 25 unit attempts since the session's creation and a milestone is decided
- **THEN** the effort request holds the latest 20 attempts, each with its round and outcome, marked as cut

#### Scenario: Excluded Inputs do not count toward the bound
- **WHEN** a main session received its context Input and 20 other delivered Inputs, and a batch is decided whose trigger Input is one more delivered Input
- **THEN** the effort request holds the 20 other Inputs as `input` events and is not marked as cut

### Requirement: Failed work context read
The phase, outcome and Input reads of an effort request SHALL run in parallel, so they add at most 2 seconds together. A read that fails, or does not answer within 2 seconds, SHALL count as failed and its late answer SHALL be ignored: the request SHALL send the stored phase kind, or none of that source's events, log a warning naming the part and the error name (`timeout` for a late read), and the decision SHALL proceed.

#### Scenario: Failed progress read keeps the decision
- **WHEN** the change progress port fails while a milestone of a main session opened in phase `plan` is decided
- **THEN** the effort request holds phase kind `plan`, its `input` events and no attempt or review, a warning is logged, and the milestone is delivered after the decision

#### Scenario: Hanging progress read is a failure
- **WHEN** the change progress port does not answer within 2 seconds while a `chat` batch of a main session is decided
- **THEN** the effort request is sent with the stored phase kind and no attempt or review, and a warning naming `timeout` is logged

#### Scenario: Failed Input read keeps the decision
- **WHEN** reading the session's Inputs fails while a milestone of a main session is decided
- **THEN** the effort request holds its attempt and review events and no `input` event, a warning naming the Input part is logged, and the decision is made
