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
- **WHEN** the user approves a Define gate asked by a main session through the composed requests service
- **THEN** the pool stores the trigger `gate` with the `answer` Input

#### Scenario: Stuck answer reaches the pool as a milestone
- **WHEN** the user answers a Stuck request raised for a change whose main session is a pool session
- **THEN** the pool stores the trigger `answer` with the `answer` Input
