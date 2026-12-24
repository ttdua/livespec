## ADDED Requirements

### Requirement: Recorded session turns
The pool SHALL store one record per turn of a session, numbered from 1 in turn order across restarts, with its state (`running`, `completed`, `interrupted` or `failed`), the number of its tool calls that completed or failed, the number of those that failed and the instant of its last recorded change. An update that arrives outside a turn SHALL change no record. Turns SHALL NOT change the session's activity rows or activity version.

#### Scenario: Turn counts its tool calls
- **WHEN** a turn runs one tool call that completes and two that fail, and then ends
- **THEN** its record has state `completed`, 3 finished tool calls and 2 failed

#### Scenario: Turn end reason is kept
- **WHEN** one turn of a session is interrupted and the next one fails
- **THEN** their records are numbered 1 and 2 and have the states `interrupted` and `failed`

#### Scenario: Update outside a turn is not recorded
- **WHEN** a message and a failed tool call arrive while the session has no running turn
- **THEN** no turn is stored, and the session's activity shows both

### Requirement: Turns after a restart
A session SHALL have at most one `running` turn. One left by an earlier run of the application SHALL become `interrupted`, with its instant unchanged, before the resumed session handles any update.

#### Scenario: Turns survive a restart
- **WHEN** a session has an ended turn with 4 failed tool calls and a running turn with 1, the application restarts, and the resumed session starts another turn
- **THEN** its records are the first turn unchanged, the second as `interrupted` with its 1 failed call and its instant unchanged, and a third as `running`

### Requirement: Turn recording order and failure
A tool call or a turn end SHALL be recorded before the step boundary it makes is handled. A turn that cannot be stored SHALL log a warning with the error name only, and MUST NOT stop the update from being handled; the next change of the same turn SHALL store the whole turn again. A turn whose number cannot be read when it starts SHALL NOT be recorded. The change to `interrupted` after a restart SHALL be tried again when the session's next turn starts. A turn whose end could not be stored therefore becomes `interrupted` when a later turn's start is stored.

#### Scenario: A turn that cannot be stored
- **WHEN** storing a turn fails during a running session with an undecided `chat` trigger, and a tool call completes
- **THEN** a warning with the error name is logged, the activity row is stored, and the batch is decided

## MODIFIED Requirements

### Requirement: Effort request events
The pool SHALL send as `input` events the session's delivered Inputs (class, text, enqueue instant), except its context Input and the Inputs of the triggers it sends. A change session SHALL also send `attempt` and `review` events (round and outcome or findings) since its creation, from the change progress port. After those exclusions, Inputs and outcomes SHALL each send at most their latest 20 events. Every session SHALL also send as `turn` events at most its latest 5 recorded turns, the running one included, each with its state, its finished and failed tool calls and the instant of its last recorded change. A turn with no finished tool call SHALL be left out and SHALL NOT count toward the 5. The events SHALL be marked as cut when a bound of 20 or 5 left some out. A `turn` event MUST carry nothing else: no text the agent wrote, no name, title, argument, path or output of a tool, and no text of a warning or permission.

#### Scenario: Inputs are sent without the context and the batch
- **WHEN** a main session received its context Input, an `instruction` "keep the API stable", a queued undelivered `signal` and then a `chat`-triggered `instruction`, and that `chat` batch is decided
- **THEN** the effort request's `input` events hold only "keep the API stable"

#### Scenario: Outcomes since creation are sent
- **WHEN** a main session created at 10:00 of a change with a red attempt at 09:50, a red attempt at 10:20 (round 1) and a review with 3 findings at 10:30 receives a `ci-failed` trigger
- **THEN** the effort request's events hold the 10:20 attempt and the review with 3 findings, and not the 09:50 attempt

#### Scenario: Shaping session sends Inputs and no outcomes
- **WHEN** a `chat` batch of a Shaping session that received its context Input (key `shaping:<id>:context:<session id>:<n>`) and then one `answer`, and in which no tool call finished, is decided
- **THEN** the change progress port is not called, the request holds the stored phase kind, and its events hold that `answer` only

#### Scenario: Sources are bounded with a flag
- **WHEN** a main session's change has 25 unit attempts since the session's creation and a milestone is decided
- **THEN** the effort request holds the latest 20 attempts, each with its round and outcome, marked as cut

#### Scenario: Excluded Inputs do not count toward the bound
- **WHEN** a main session received its context Input and 20 other delivered Inputs, and a batch is decided whose trigger Input is one more delivered Input
- **THEN** the effort request holds the 20 other Inputs as `input` events and is not marked as cut

#### Scenario: Repeated tool failures reach the next re-decision
- **WHEN** a main session ends a turn in which 5 tool calls failed and 1 completed, and its next `chat` batch is decided
- **THEN** the effort request's events hold a `turn` with state `completed`, 6 finished tool calls and 5 failed

#### Scenario: The failure that leads to the decision is counted
- **WHEN** a `chat` trigger is undecided in a running turn with 2 failed tool calls, and a third tool call fails
- **THEN** the effort request made at that boundary holds a `turn` with state `running`, 3 finished tool calls and 3 failed

#### Scenario: Only the latest turns are sent
- **WHEN** a main session with 7 ended turns, each with a finished tool call, followed by one turn without one, has a batch decided
- **THEN** the effort request holds the latest 5 of the 7 turns as `turn` events and is marked as cut

#### Scenario: Tool data and agent text are not sent
- **WHEN** a tool call titled `curl -H 'X-Key: abc' https://example.com` with argument, path and output texts of its own fails, the agent writes a message, a warning and a denied permission are recorded in the same turn, and the next batch is decided
- **THEN** the effort request counts the failed call and holds none of these texts

#### Scenario: Session without recorded turns
- **WHEN** a session whose turns all ended before turns were recorded has a batch decided
- **THEN** the effort request holds its other events and no `turn` event, and no warning is logged

#### Scenario: Shaping session sends its turns
- **WHEN** a `chat` batch of a Shaping session whose last turn had 2 failed tool calls is decided
- **THEN** the effort request holds a `turn` with 2 finished tool calls and 2 failed

### Requirement: Failed work context read
The phase, outcome, Input and turn reads of an effort request SHALL run in parallel, so they add at most 2 seconds together. A read that fails, or does not answer within 2 seconds, SHALL count as failed and its late answer SHALL be ignored: the request SHALL send the stored phase kind, or none of that source's events, log a warning naming the part and the error name (`timeout` for a late read), and the decision SHALL proceed.

#### Scenario: Failed progress read keeps the decision
- **WHEN** the change progress port fails while a milestone of a main session opened in phase `plan` is decided
- **THEN** the effort request holds phase kind `plan`, its `input` events and no attempt or review, a warning is logged, and the milestone is delivered after the decision

#### Scenario: Hanging progress read is a failure
- **WHEN** the change progress port does not answer within 2 seconds while a `chat` batch of a main session is decided
- **THEN** the effort request is sent with the stored phase kind and no attempt or review, and a warning naming `timeout` is logged

#### Scenario: Failed Input read keeps the decision
- **WHEN** reading the session's Inputs fails while a milestone of a main session is decided
- **THEN** the effort request holds its attempt and review events and no `input` event, a warning naming the Input part is logged, and the decision is made

#### Scenario: Failed turn read keeps the decision
- **WHEN** reading the session's turns fails while a milestone of a main session is decided
- **THEN** the effort request holds its other events and no `turn` event, a warning naming the turn part is logged, and the decision is made
