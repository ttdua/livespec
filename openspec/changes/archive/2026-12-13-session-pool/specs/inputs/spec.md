## ADDED Requirements

### Requirement: Delivery stops at a held Input
A delivery MAY name one queued Input of the session to hold. It SHALL then hand, in order, only the queued Inputs enqueued before the held one, and MUST leave the held Input and every Input after it `queued`, so per-session order is kept. A held Input that is not queued for the session MUST be ignored, and the delivery SHALL run as if none were named. Waking rules apply to the Inputs that would be handed: when none of them would wake an idle session, nothing is handed.

#### Scenario: Running session stops before the held Input
- **WHEN** a `signal` A, an `answer` B and a `notice` C are queued in that order for a running session and delivery runs holding B
- **THEN** only A is handed to the port and `delivered`, and B and C stay `queued`

#### Scenario: Held Input first hands nothing
- **WHEN** an `answer` B and a `signal` C are queued for an idle session and delivery runs with waking allowed holding B
- **THEN** nothing is handed to the port and both stay `queued`

#### Scenario: Unknown held Input is ignored
- **WHEN** a `signal` is queued for a running session and delivery runs holding an Input that is already `read`
- **THEN** the signal is handed to the port and `delivered`

### Requirement: Requeue after an agent restart
The service SHALL requeue, for one session, every Input that is `delivered` to that session and not yet `read`, setting it back to `queued` for the same session and recording a `requeued` transition, because the agent process that held them in its inbox is gone. Requeue MUST NOT touch `queued`, `read` or `acknowledged` Inputs or Inputs of other sessions, MUST keep the Inputs' enqueue order, and MUST be serialised with the session's deliveries and transfers. Requeue is meant only for a session the caller has just resumed in a new agent process.

#### Scenario: Unread Inputs return to the queue
- **WHEN** session `s-1` has a `delivered` Input A, a `read` Input B and a `queued` Input C, and `s-1` is requeued
- **THEN** A is `queued` with a `requeued` transition for `s-1`, B stays `read`, and a following delivery to the idle session with waking allowed hands A then C

#### Scenario: Nothing to requeue
- **WHEN** a session with no delivered Input is requeued
- **THEN** no transition is recorded and no event is published

## MODIFIED Requirements

### Requirement: Input states
An Input SHALL be in one of the states `queued`, `delivered`, `read` or `acknowledged`; `acknowledged` MUST apply to `instruction` Inputs only. Every change SHALL be appended to the Input's history as a transition of kind `queued`, `delivered`, `read`, `acknowledged`, `transferred` or `requeued`, with the session it concerns and the time from the `Clock`. A transfer sets the state back to `queued` and records a `transferred` transition; a requeue sets it back to `queued` for the same session and records a `requeued` transition; earlier transitions are kept.

#### Scenario: Transitions form the history
- **WHEN** an instruction is enqueued, delivered to a running session, read when the turn completes, and acknowledged
- **THEN** its history lists `queued`, `delivered`, `read` and `acknowledged` in order, each with the session id and the clock time of the change

#### Scenario: Requeue is part of the history
- **WHEN** an Input is delivered to `s-1`, `s-1` is requeued, and the Input is delivered again
- **THEN** its history lists `queued`, `delivered`, `requeued` and `delivered`, each with `s-1`

### Requirement: No Input is delivered twice
An Input MUST NOT be handed to the same session twice, except once more after a requeue of that session, and a `read` or `acknowledged` Input MUST NOT be handed to any session again. Delivery MUST hand only `queued` Inputs, and deliveries, transfers and requeues touching one session MUST NOT interleave. An Input whose port call succeeded but whose `delivered` record was not stored stays `queued` for the same session, and handing it again MUST rely on the port's idempotency by input id, which returns the first result without a second delivery.

#### Scenario: Repeated delivery hands nothing new
- **WHEN** delivery runs twice for a running session with one queued Input
- **THEN** the agent session fake records that Input once

#### Scenario: Concurrent deliveries do not duplicate
- **WHEN** two deliveries for the same session start at the same time with two queued Inputs
- **THEN** the agent session fake records each Input once, in order

#### Scenario: Crash between send and record
- **WHEN** the port accepted an Input but the repository failed to record `delivered`, and delivery runs again for the same session with a working repository
- **THEN** the first delivery returns the failure, the port returns its first result on the retry, the agent session fake records the Input once, and the Input is `delivered`

#### Scenario: Port failure stops the batch
- **WHEN** the port refuses the second of three queued Inputs
- **THEN** delivery returns the port's error, the first Input is `delivered`, and the second and third stay `queued`

#### Scenario: Requeued Input is handed once more
- **WHEN** an Input delivered to `s-1` is requeued for `s-1` and delivery to `s-1` runs twice with a fresh agent session fake
- **THEN** the fresh fake records that Input once

### Requirement: Input state events
Every `delivered`, `read`, `acknowledged`, `transferred` and `requeued` transition SHALL publish exactly one `input.state-changed` event with the Input's project, the input id, the session the transition concerns (the replacement session for a transfer) and the transition as `state`, after the store commits that transition. A transition that is not stored (a refused record, a repeat, a refusal) MUST publish nothing, and a failing event handler MUST NOT change the operation's result.

#### Scenario: Lifecycle publishes one event per transition
- **WHEN** an instruction is enqueued for a watched running session `s-1`, delivered, read when the turn completes, and acknowledged twice
- **THEN** after `input.queued`, one `input.state-changed` each is published for `delivered`, `read` and `acknowledged`, in that order, each with that input id and `s-1`

#### Scenario: Transfer publishes per moved Input
- **WHEN** session `s-1` has a queued and a delivered-but-unread Input and a read Input, and it is replaced by `s-2`
- **THEN** two `input.state-changed` events with state `transferred` and session `s-2` are published, one per moved Input, and none for the read Input

#### Scenario: Requeue publishes per requeued Input
- **WHEN** session `s-1` has two delivered-but-unread Inputs and a read Input, and `s-1` is requeued
- **THEN** two `input.state-changed` events with state `requeued` and session `s-1` are published

#### Scenario: Refused or repeated changes publish nothing
- **WHEN** a still-queued instruction is acknowledged, a delivery hands nothing, and a session is transferred onto itself
- **THEN** no `input.state-changed` event is published

#### Scenario: Events follow commit
- **WHEN** the repository fails while recording the second of two deliveries
- **THEN** one `input.state-changed` event with state `delivered` is published for the first Input and none for the second
