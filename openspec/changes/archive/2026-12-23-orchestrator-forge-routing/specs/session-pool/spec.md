## ADDED Requirements

### Requirement: Later sources of a Shaping session
After ensuring and enqueueing the context, the pool SHALL enqueue to the Shaping's live, pending or opened session every source the port answers with a sequence number above the one the session's context covers, in sequence order, each with the source's text and class and with key `shaping:<shaping id>:source:<sequence number>`. A repeated ensure or a replacement MUST NOT enqueue a source again.

#### Scenario: Added source reaches the live session once
- **WHEN** the session of Shaping `sh-1` holds a context covering sources up to 2, source 3 is added, and the session is ensured twice
- **THEN** the session holds one Input for source 3 and none for sources 1 and 2

#### Scenario: Sources in the first context are not repeated
- **WHEN** a Shaping with two sources gets its session
- **THEN** the session holds the context Input and no source Input

#### Scenario: Unread source moves with the replacement
- **WHEN** a session holds an unread context covering source 1 and an unread Input for source 2, fails, and its successor is opened
- **THEN** the successor holds the moved context and one Input for source 2

#### Scenario: Replacement after a read context
- **WHEN** a session read its context and its Input for source 2, then fails, and its successor is opened
- **THEN** the successor holds a new context covering source 2 and no Input for source 2

#### Scenario: Context written before sources were numbered
- **WHEN** a live session holds a context with key `shaping:sh-1:context:<session id>` without a number, and its session is ensured
- **THEN** no second context is enqueued and every source is enqueued once

### Requirement: Failed source delivery
While the session holds no context Input, because enqueueing it failed, it MUST enqueue no source. A failure to enqueue one SHALL be logged by ids and code only.

#### Scenario: Failed context holds the sources back
- **WHEN** enqueueing the context fails, and the session is ensured again with the queue working
- **THEN** after the first ensure the session holds no source Input, and after the second it holds the context

## MODIFIED Requirements

### Requirement: Shaping session source
The pool package SHALL provide Shaping sessions over the pool that read a Shaping only through a `ShapingSessionSource` port. For a Shaping and a generation the port SHALL answer the open request of its Shaping session, the text of its context, the highest sequence number of the sources that context holds, and the sources with their sequence numbers, texts and Input classes, or nothing when the Shaping cannot have a session; on nothing, ensuring MUST open no session and enqueue no Input.

#### Scenario: A source without an answer opens nothing
- **WHEN** the source answers nothing for Shaping `sh-1` and its session is ensured
- **THEN** no session is opened and no Input is enqueued

### Requirement: Shaping session context
After ensuring, the live, pending or opened Shaping session SHALL hold the source's context, read for that session's generation, as an `instruction` with key `shaping:<shaping id>:context:<session id>:<n>`, `n` being the highest sequence number of the sources it holds. It MUST NOT be enqueued when the session already holds a context Input of that Shaping in any state, its own or one moved from a predecessor, so each session gets the context once.

#### Scenario: The context is enqueued once
- **WHEN** the session of Shaping `sh-1` is ensured twice
- **THEN** its Shaping session holds one context `instruction`

#### Scenario: An unread context moves with the replacement
- **WHEN** a Shaping session fails before reading its context and its successor is opened
- **THEN** the successor holds the moved context and no second one

#### Scenario: A read context is not sent again
- **WHEN** the session of `sh-1` has read its context, a source is added, and the session is ensured
- **THEN** the session holds one context Input

### Requirement: Effort request events
The pool SHALL send as `input` events the session's delivered Inputs (class, text, enqueue instant), except its context Input and the Inputs of the triggers it sends. A change session SHALL also send `attempt` and `review` events (round and outcome or findings) since its creation, from the change progress port. After those exclusions, Inputs and outcomes SHALL each send at most their latest 20 events, marked as cut when either left some out.

#### Scenario: Inputs are sent without the context and the batch
- **WHEN** a main session received its context Input, an `instruction` "keep the API stable", a queued undelivered `signal` and then a `chat`-triggered `instruction`, and that `chat` batch is decided
- **THEN** the effort request's `input` events hold only "keep the API stable"

#### Scenario: Outcomes since creation are sent
- **WHEN** a main session created at 10:00 of a change with a red attempt at 09:50, a red attempt at 10:20 (round 1) and a review with 3 findings at 10:30 receives a `ci-failed` trigger
- **THEN** the effort request's events hold the 10:20 attempt and the review with 3 findings, and not the 09:50 attempt

#### Scenario: Shaping session sends Inputs and no outcomes
- **WHEN** a `chat` batch of a Shaping session that received its context Input (key `shaping:<id>:context:<session id>:<n>`) and then one `answer` is decided
- **THEN** the change progress port is not called, the request holds the stored phase kind, and its events hold that `answer` only

#### Scenario: Sources are bounded with a flag
- **WHEN** a main session's change has 25 unit attempts since the session's creation and a milestone is decided
- **THEN** the effort request holds the latest 20 attempts, each with its round and outcome, marked as cut

#### Scenario: Excluded Inputs do not count toward the bound
- **WHEN** a main session received its context Input and 20 other delivered Inputs, and a batch is decided whose trigger Input is one more delivered Input
- **THEN** the effort request holds the 20 other Inputs as `input` events and is not marked as cut
