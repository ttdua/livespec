## ADDED Requirements

### Requirement: Enqueue without waiting for the agent
`SessionPool.enqueue` SHALL accept a delivery option, `awaited` (the default) or `background`. With `background` it SHALL return once the Input and its trigger are stored, without waiting for the delivery or the agent; refusals are the same, and the delivery SHALL be scheduled as for `awaited`. A failed background delivery MUST be logged and MUST NOT reject anything.

#### Scenario: Hung agent does not hold a background enqueue
- **WHEN** a turn of a main session on a model flagged `effort-change-breaks-cache` runs, its agent never answers the delivery request, and an `answer` with a trigger is enqueued with `background`
- **THEN** the call returns the stored Input, and its trigger is stored

#### Scenario: Background Input is delivered once
- **WHEN** an `answer` is enqueued with `background` for an idle session
- **THEN** the agent receives it once

#### Scenario: Background enqueue refuses an unknown session
- **WHEN** an Input is enqueued with `background` for a session the pool does not know
- **THEN** the result is `session-not-found` and nothing is stored

#### Scenario: Failed background delivery is only logged
- **WHEN** an `answer` is enqueued with `background` for a session whose turn runs, and the agent refuses the delivery
- **THEN** the call returned the stored Input, the Input is still `queued`, and one warning with the session id is logged

### Requirement: No delivery before a session is resumed
After a restart the pool MUST NOT deliver an Input to a stored session, or decide the effort of its milestone, before that session is resumed or launched. An Input enqueued in between SHALL stay `queued` with its trigger undecided, and SHALL be handled once it is (see "Resume after restart").

#### Scenario: Milestone enqueued before the resume keeps its effort decision
- **WHEN** a main session on an unflagged model with effort `medium` was idle when the app stopped, a new pool on the same store enqueues an `answer` milestone for it before `recover`, the decider answers `high`, and `recover` then runs
- **THEN** no effort request is made before `recover`; afterwards one is made, the session's effort is `high`, and the agent receives the Input once

## MODIFIED Requirements

### Requirement: Input delivery through the pool
Enqueueing an Input for a pool session SHALL store it through the Input queue and then schedule delivery to that session with waking allowed; the pool SHALL watch every live session so reads are recorded. The pool SHALL accept an optional effort trigger with an Input, its kind (one of the effort trigger kinds of `decider-system-one`: `phase`, `gate`, `answer`, `chat`, `instruction`, `ci-failed` or `review-comment`) and an id unique within the session, and record it with the Input; the application code that produces such an Input passes it. Triggers recorded before this change as milestones SHALL keep their kind, id and outcome. The composition root SHALL bind the `InputSink` port of `@livespec/changes` and the `RequestInputs` port of `@livespec/requests` so that an Input with a trigger is enqueued through `SessionPool.enqueue` with that trigger, and an Input without one is stored through the Input queue as before; the phase entry (`phase`), gate decision (`gate`) and Stuck or scope-decision answer (`answer`) milestones thus reach the main or Shaping session through the pool. A refusal of the pool SHALL be returned to the port as its failure.

#### Scenario: Input reaches a running session at its next step
- **WHEN** a turn of a pool session on the `pi` profile runs on the fake ACP agent with steering, and a `signal` is enqueued for it
- **THEN** the fake receives the signal's text through `_session/steering` before the turn ends, and the Input is `delivered`, then `read` when the turn completes

#### Scenario: Trigger is recorded with the Input
- **WHEN** an `instruction` Input is enqueued with trigger kind `chat` and id `chat:m-1`
- **THEN** the pool stores the trigger `chat` `chat:m-1` for that Input with no outcome

#### Scenario: Phase entry reaches the pool as a milestone
- **WHEN** the composed changes service moves a started change from `plan` to `build` on an unflagged model whose main session is idle
- **THEN** the pool stores the trigger `phase` `change:<id>:phase:build:1` with the phase entry Input, and one effort request is made for it before the Input is delivered

#### Scenario: Repeated phase entry asks once
- **WHEN** the same phase entry Input with its `phase` trigger is enqueued twice through the composed `InputSink`
- **THEN** one Input and one trigger are stored, and one effort request is made

#### Scenario: Input without a trigger keeps the queue path
- **WHEN** the composed `InputSink` enqueues the context Input, which has no trigger
- **THEN** the Input is stored in the Input queue, `SessionPool.enqueue` is not called, and no trigger is stored

#### Scenario: Pool refusal is the port's failure
- **WHEN** the composed `RequestInputs` enqueues a milestone Input for a session the pool does not know
- **THEN** the port answers `session-not-found` and the requests service logs it without refusing the answer

#### Scenario: Gate answer reaches the pool as a milestone
- **WHEN** the user approves a Define gate asked by a main session through the composed requests service, and the effects run
- **THEN** the pool stores the trigger `gate` with the `answer` Input

#### Scenario: Stuck answer reaches the pool as a milestone
- **WHEN** the user answers a Stuck request raised for a change whose main session is a pool session, and the effects run
- **THEN** the pool stores the trigger `answer` with the `answer` Input
