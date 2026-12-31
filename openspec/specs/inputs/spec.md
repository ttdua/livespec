# inputs Specification

## Purpose

Defines `@livespec/inputs`: the per-session Input queue that keeps the workbench non-blocking. It stores Inputs of class `answer`, `instruction`, `signal` or `notice` per agent session with an idempotency key, keeps their order and their states `queued`, `delivered`, `read` and `acknowledged`, delivers them through `AgentSessionPort` by steering a running session or waking an idle one (never for notices alone), never hands the same Input to a session twice, moves unread Inputs to a replacement session, and records how the orchestrator routed each chat message, with its redirects.

## Requirements

### Requirement: Inputs package
The system SHALL provide a workspace package `@livespec/inputs` that owns the Input queue and the routing records. It MUST store them in its own tables, added by a migration module named `inputs`, and its domain rules MUST import nothing but `@livespec/contracts` and perform no I/O, clock or randomness calls.

#### Scenario: Migrations create the tables
- **WHEN** a new test store is migrated with the `inputs` migration module
- **THEN** the Input, Input transition, routing record, routing redirect and routing issue link tables exist and the migration is recorded under the `inputs` module

#### Scenario: Domain stays pure
- **WHEN** the repository guard scans `packages/inputs/src/domain/`
- **THEN** it finds no import other than `@livespec/contracts` and relative paths, and no use of `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.` or `process.`

### Requirement: Enqueue an Input
Enqueueing SHALL store an Input for one agent session with its project, class (`answer`, `instruction`, `signal` or `notice`), text and a producer-supplied idempotency key, in state `queued`, and SHALL publish `input.queued` with the input id and session id after the store commits. The service MUST validate before anything else and refuse with `invalid-input`, storing nothing, an unknown class, text that is empty or only whitespace, or a key that is empty, longer than 200 characters or contains control characters.

#### Scenario: New Input is queued
- **WHEN** an `instruction` with key `chat:m-1` is enqueued for session `s-1`
- **THEN** the result reports it added, the Input is `queued` for `s-1`, a `queued` transition is recorded, and one `input.queued` event with that input id and `s-1` is published

#### Scenario: Unknown class is refused
- **WHEN** an Input of class `chat` is enqueued
- **THEN** the result is `invalid-input`, nothing is stored and no event is published

#### Scenario: Invalid key or text is refused
- **WHEN** Inputs are enqueued with an empty key, a key of 201 characters, a key containing a newline, and text of only spaces
- **THEN** each result is `invalid-input` and nothing is stored

### Requirement: Enqueue is idempotent by key
Idempotency keys MUST be unique across the whole store, not per session or project. Enqueueing a valid Input with a key that is already stored MUST return the stored Input, report it as not added, store nothing and publish no event, whatever its other fields hold. The queue MUST NOT check that the addressed session exists or is open; an Input for a closed or unknown session stays `queued` until it is transferred.

#### Scenario: Repeated key returns the first Input
- **WHEN** an Input with key `verify:run-7` is enqueued twice, the second time with different text and another session
- **THEN** both calls return the same input id, the first text and the first session, the second reports not added, and one `input.queued` event was published in total

### Requirement: Per-session order
A session SHALL take its Inputs in their original enqueue order, across all classes. Inputs transferred to a replacement session MUST keep that original order, interleaved by enqueue order with the replacement's own Inputs.

#### Scenario: Inputs are delivered in enqueue order
- **WHEN** a `signal`, an `answer` and an `instruction` are enqueued in that order for a running session and delivery runs
- **THEN** the session receives them in that order

#### Scenario: Transferred Inputs keep enqueue order
- **WHEN** Input A is enqueued for `s-1`, Input B for `s-2`, Input C for `s-1`, and `s-1` is replaced by `s-2` before any delivery
- **THEN** delivery to `s-2` hands A, B, C in that order

### Requirement: Input states
An Input SHALL be in one of the states `queued`, `delivered`, `read` or `acknowledged`; `acknowledged` MUST apply to `instruction` Inputs only. Every change SHALL be appended to the Input's history as a transition of kind `queued`, `delivered`, `read`, `acknowledged`, `transferred` or `requeued`, with the session it concerns and the time from the `Clock`. A transfer sets the state back to `queued` and records a `transferred` transition; a requeue sets it back to `queued` for the same session and records a `requeued` transition; earlier transitions are kept.

#### Scenario: Transitions form the history
- **WHEN** an instruction is enqueued, delivered to a running session, read when the turn completes, and acknowledged
- **THEN** its history lists `queued`, `delivered`, `read` and `acknowledged` in order, each with the session id and the clock time of the change

#### Scenario: Requeue is part of the history
- **WHEN** an Input is delivered to `s-1`, `s-1` is requeued, and the Input is delivered again
- **THEN** its history lists `queued`, `delivered`, `requeued` and `delivered`, each with `s-1`

### Requirement: Delivery to a running session
Delivering to a running session SHALL hand every `queued` Input of that session to `AgentSessionPort.deliver`, in order, so the running turn takes it at its next step, and SHALL mark each one `delivered` after the port accepts it. Inputs of every class, `notice` included, MUST be delivered to a running session.

#### Scenario: Running session is steered
- **WHEN** a `notice` and a `signal` are queued for a session whose turn is running and delivery runs
- **THEN** both are handed to the port in order, the port reports `steered` for each, both are `delivered`, and no new turn is started

### Requirement: Waking an idle session
Delivering to an idle session with waking allowed SHALL start a turn when at least one queued Input of that session is not a `notice`, and SHALL then deliver every queued Input of the session, notices included, in order. When every queued Input is a `notice`, or waking is not allowed, delivery MUST hand nothing to the port and leave the Inputs `queued`. Delivering to a closed session MUST hand nothing to the port. The service SHALL tell whether a session has a queued Input that would wake it.

#### Scenario: Notice does not wake an idle session
- **WHEN** only a `notice` is queued for an idle session and delivery runs with waking allowed
- **THEN** nothing is handed to the port, the session stays idle and the notice stays `queued`

#### Scenario: Notice is delivered with the next turn
- **WHEN** a `notice` and then an `answer` are queued for an idle session and delivery runs with waking allowed
- **THEN** the notice is handed to the port first and starts the turn, the answer is steered into it, and both are `delivered`

#### Scenario: Waking not allowed
- **WHEN** an `answer` is queued for an idle session and delivery runs with waking not allowed
- **THEN** nothing is handed to the port and the answer stays `queued`

#### Scenario: Closed session receives nothing
- **WHEN** an `answer` is queued for a closed session and delivery runs with waking allowed
- **THEN** nothing is handed to the port and the answer stays `queued`

#### Scenario: Waking input is reported
- **WHEN** a session has only a queued `notice`, and then a `signal` is enqueued for it
- **THEN** the service reports no waking Input before the `signal` and a waking Input after it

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

### Requirement: Read from session updates
Read SHALL be recorded only for watched sessions; the caller that owns a live session (the session pool) MUST watch it. While a session is watched, an Input SHALL become `read` when a turn starts with its id among the started input ids, and every Input of the session that is `delivered` when a turn ends `completed` SHALL become `read`. A turn that ends `interrupted` or `failed` MUST leave its delivered Inputs `delivered`; they become `read` when a later turn of the same session completes, since the agent's inbox keeps them. Calling the unsubscribe function returned by watching MUST stop read recording for that session. Delivered-but-unread Inputs MUST NOT be handed again to the same session. A failure while recording a read MUST be logged as a warning and MUST NOT be thrown to the port.

#### Scenario: Waking Input is read at turn start
- **WHEN** an `answer` wakes an idle watched session
- **THEN** the answer is `read` once the turn starts

#### Scenario: Steered Input is read when the turn completes
- **WHEN** a `signal` is steered into a running watched session and the turn then completes
- **THEN** the signal is `delivered` before the turn ends and `read` after it

#### Scenario: Interrupted turn leaves Inputs unread
- **WHEN** a `signal` is steered into a running watched session and the turn is interrupted
- **THEN** the signal stays `delivered`, and a later delivery to the same session does not hand it again

#### Scenario: Unwatched session records no read
- **WHEN** an `answer` wakes an idle session that is not watched, or whose watch was unsubscribed, and the turn completes
- **THEN** the answer stays `delivered`

#### Scenario: Read failure is logged, not thrown
- **WHEN** the repository fails while a completed turn's Inputs are marked read
- **THEN** the port's listener returns normally and a warning naming the session is logged

### Requirement: Acknowledge an instruction
Acknowledging SHALL move a `delivered` or `read` instruction to `acknowledged`. It MUST refuse, checked in this order, an unknown input id with `input-not-found`, an Input that is not an instruction with `not-an-instruction`, and an instruction still `queued` with `not-delivered`. Acknowledging an already acknowledged instruction MUST succeed without recording another transition. A delivered instruction that was transferred is `queued` again and MUST be refused with `not-delivered` until it is delivered to the replacement.

Acknowledging the next instruction of a session SHALL take the session id and a one-line acknowledgement and SHALL refuse, checked in this order, a line that is not 1 to 200 characters after trimming or holds a line break with `invalid-input`, and a session with no instruction in state `delivered` or `read` with `nothing-to-acknowledge`. The caller MAY limit it to instructions whose idempotency key starts with one of given prefixes; every other instruction SHALL then be left out, as if it were not there. Otherwise it SHALL acknowledge, as above, the session's oldest such instruction by queue position, storing the trimmed line with it in the same transaction, and return the Input. The stored line SHALL be returned as `ackLine` by `get` and `list` (absent when none) and MUST NOT be overwritten; acknowledging by input id stores no line. The line SHALL be stored in a nullable column added to the Input table by a new migration of the `inputs` module. It SHALL be traced as span `inputs.acknowledge`.

#### Scenario: Instruction acknowledged after delivery
- **WHEN** a delivered instruction is acknowledged twice
- **THEN** it is `acknowledged` with one `acknowledged` transition

#### Scenario: Answer cannot be acknowledged
- **WHEN** a delivered `answer` is acknowledged
- **THEN** the result is `not-an-instruction` and the answer's state is unchanged

#### Scenario: Queued instruction cannot be acknowledged
- **WHEN** a still-queued instruction is acknowledged
- **THEN** the result is `not-delivered` and its state is unchanged

#### Scenario: Unknown input cannot be acknowledged
- **WHEN** an input id that was never enqueued is acknowledged
- **THEN** the result is `input-not-found`

#### Scenario: Next instruction acknowledged with a line
- **WHEN** session `s-1` has a delivered `answer`, then delivered instructions `i-1` and `i-2`, and its next instruction is acknowledged twice with lines `on it` and `checking`
- **THEN** `i-1` is `acknowledged` with line `on it`, `i-2` is `acknowledged` with line `checking`, the answer is unchanged, and one `input.state-changed` with state `acknowledged` was published for each

#### Scenario: Nothing left to acknowledge
- **WHEN** session `s-1` has only a queued instruction and an acknowledged one, and its next instruction is acknowledged
- **THEN** the result is `nothing-to-acknowledge` and nothing changes

#### Scenario: Line survives a restart
- **WHEN** an instruction is acknowledged with line `on it` and the store is closed and reopened
- **THEN** reading the Input returns state `acknowledged` and line `on it`

#### Scenario: Invalid acknowledgement line
- **WHEN** session `s-1` has a delivered instruction and its next instruction is acknowledged with `  `, with 201 characters, and with `a\nb`
- **THEN** each result is `invalid-input` and the instruction stays `delivered`

#### Scenario: Acknowledging by id stores no line
- **WHEN** a delivered instruction is acknowledged by its input id and then read with `get` and `list`
- **THEN** both reads return it `acknowledged` without `ackLine`

#### Scenario: Limited to key prefixes
- **WHEN** session `s-1` read instructions with keys `change:c1:context` and `chat:p1:m1:1:c1`, and its next instruction is acknowledged twice with the prefix `chat:`
- **THEN** the second instruction is acknowledged, the first is unchanged, and the second call is `nothing-to-acknowledge`

### Requirement: Unread Inputs move to a replacement session
Transferring from one session to its replacement SHALL move every Input of the old session that is `queued` or `delivered` to the new session in state `queued`, in one transaction, recording a `transferred` transition and keeping earlier transitions, and SHALL return the moved input ids. The caller MAY name Inputs that stay with the old session, and MAY carry a write that runs in the same transaction with the moved Inputs; a failing write MUST move nothing. `read` and `acknowledged` Inputs MUST stay with the old session. Delivery to the replacement MUST hand each moved Input once. Transferring a session onto itself MUST be refused with `same-session`.

#### Scenario: Unread Inputs reach the replacement session
- **WHEN** session `s-1` has a read Input, a delivered-but-unread Input and a queued Input, it is replaced by `s-2`, and delivery runs for `s-2` with waking allowed
- **THEN** `s-2` receives the delivered-but-unread Input and the queued Input once each, in their original order, the read Input stays with `s-1`, and the moved delivered Input's history keeps its `delivered` transition followed by `transferred`

#### Scenario: Restart keeps the queue
- **WHEN** Inputs are queued, the store is closed and reopened by new services, and the session is replaced by a new one
- **THEN** the replacement receives every unread Input once

#### Scenario: Transfer onto the same session is refused
- **WHEN** session `s-1` is transferred onto `s-1`
- **THEN** the result is `same-session` and nothing moves

#### Scenario: Named Inputs stay
- **WHEN** `s-1` holds queued Inputs A and B and is transferred to `s-2` with A named to stay
- **THEN** `s-2` holds B, and A is still `queued` for `s-1`

#### Scenario: Failing write moves nothing
- **WHEN** a transfer carries a write that throws
- **THEN** every Input is still with the old session and no event is published

### Requirement: Routing records
The routing log SHALL record, for one chat message of a project, the orchestrator's decision (`reply`, `command`, `attach` or `shape`), its reason, the quoted evidence from the message, the time from the `Clock`, and for `attach` the target change and optionally the Input created for it; for other decisions it MUST store no change and no Input. For any decision it SHALL store the named issues, when given: at most 20 distinct positive integers, an empty list being kept apart from none given. It MUST refuse with `invalid-routing` an unknown decision, an empty reason, empty evidence or an empty quote, an `attach` without a change and a list of issues outside those bounds; and with `already-routed` a second record for the same message.

#### Scenario: Attach is recorded
- **WHEN** message `m-1` is recorded as `attach` to change `c-1` with reason "explicit reference" and evidence `["@c-1 please also cover the CLI"]`
- **THEN** reading the record returns that decision, reason, evidence, change, input and time, with `current` equal to the original decision

#### Scenario: Invalid routing is refused
- **WHEN** a message is recorded as `attach` with no change, then with an empty reason, then with no evidence, then with an empty quote
- **THEN** each result is `invalid-routing` and nothing is stored

#### Scenario: Second record is refused
- **WHEN** message `m-1` is recorded twice
- **THEN** the second result is `already-routed` and the first record is unchanged

#### Scenario: Invalid issues are refused
- **WHEN** a message is recorded with issues `[0]`, then `[12, 12]`, then 21 numbers
- **THEN** each result is `invalid-routing` and nothing is stored

### Requirement: Routing redirects
Redirecting a routed message SHALL append a redirect with the new decision, the time from the `Clock`, the named issues when given, and for `attach` the target change and optionally an Input; for other decisions it MUST store no change and no Input. A redirect MUST be validated first and refused with `invalid-routing` for an unknown decision, an `attach` without a change or issues a record would refuse, and only then refused with `routing-not-found` when the message has no record. The record's `current` routing MUST be the latest redirect, or the original decision when there is none.

#### Scenario: Redirects are kept in order
- **WHEN** a message routed `reply` is redirected to `shape` and then to `attach` on change `c-2`
- **THEN** the record lists both redirects in order and `current` is `attach` on `c-2`

#### Scenario: Redirect without a record is refused
- **WHEN** message `m-9`, never recorded, is redirected
- **THEN** the result is `routing-not-found`

#### Scenario: Redirect to attach needs a change
- **WHEN** a recorded message is redirected to `attach` with no change
- **THEN** the result is `invalid-routing` and no redirect is stored

### Requirement: List Inputs of a scope
The Input queue SHALL list the Inputs of one session or one project with their current state, in queue order, optionally limited to a set of states (none given: every state). The read MUST run one store query whatever the number of Inputs; an empty state filter MUST return nothing without a query. It SHALL be traced as span `inputs.list`.

#### Scenario: Session list in one query
- **WHEN** 20 Inputs are enqueued for session `s-1`, some delivered, and the session's Inputs are listed
- **THEN** the 20 Inputs are returned in enqueue order with their states, exactly one store query ran for the list, and an `inputs.list` span was recorded

#### Scenario: State filter
- **WHEN** session `s-1` has a queued, a delivered and a read Input, and its Inputs are listed with states `queued` and `delivered`
- **THEN** only the queued and the delivered Input are returned, in enqueue order

#### Scenario: Project list
- **WHEN** project `p-1` has Inputs for sessions `s-1` and `s-2`, project `p-2` has one Input, and the Inputs of `p-1` are listed
- **THEN** every Input of `p-1` is returned in enqueue order and none of `p-2`

#### Scenario: Empty state filter
- **WHEN** a session's Inputs are listed with an empty list of states
- **THEN** the result is empty and no store query ran

### Requirement: List routing records
The routing log SHALL read the routing records of a list of message ids of one project and return one entry per requested id, in the requested order: the record with its redirects and `current` routing, equal to what reading that message alone returns, or `undefined` for a message without a record. The read MUST run at most two store queries, whatever the number of ids, and an empty list MUST return an empty result without a store query. It SHALL be traced as span `routing.list`.

#### Scenario: Twenty messages in two queries
- **WHEN** 20 messages of project `p-1` are routed, some of them redirected, and the 20 ids are listed
- **THEN** each entry equals reading that message alone, the entries follow the requested order, at most two store queries ran for the list, and a `routing.list` span was recorded

#### Scenario: Missing records
- **WHEN** messages `m-1` and `m-3` are routed, `m-2` is not, and `m-1`, `m-2`, `m-3` are listed
- **THEN** the result is the record of `m-1`, `undefined`, the record of `m-3`

#### Scenario: Records of another project are not returned
- **WHEN** message `m-1` is routed in project `p-2` and `m-1` is listed for project `p-1`
- **THEN** the result is `[undefined]`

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

### Requirement: Input events leave the session step first
Events of the delivery, read recording and transfer of a session MUST be published after that session's serialized step ends, so a handler may start a delivery on the same session without waiting on itself.

#### Scenario: Handler may deliver again
- **WHEN** a handler subscribed to `input.state-changed` starts a delivery for the same session and awaits it
- **THEN** the original delivery and the handler's delivery both complete

### Requirement: Routing events
Recording a routing and redirecting one SHALL each publish exactly one `message.routed` event with the project, the message id and the routing in force after the write (the recorded decision, or the redirect's decision), with the change id only for `attach`, after the store commits. A refused record or redirect MUST publish nothing.

#### Scenario: Record and redirect publish
- **WHEN** message `m-1` is recorded as `reply` and then redirected to `attach` on change `c-2`
- **THEN** two `message.routed` events for `m-1` are published, the first with decision `reply` and no change, the second with decision `attach` and change `c-2`

#### Scenario: Refused routing publishes nothing
- **WHEN** message `m-1` is recorded twice, and message `m-9`, never recorded, is redirected
- **THEN** only the first record publishes a `message.routed` event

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

### Requirement: Routing record read
Reading the routing record of one message of a project SHALL return the record with its redirects and `current` routing, `routing-not-found` when the message has no record, and `store-failed` when the store fails, after logging the failure at `error` level with the project and message ids. A store failure MUST NOT be answered as `routing-not-found`.

#### Scenario: Missing record
- **WHEN** message `m-9` of project `p-1` was never recorded and its record is read
- **THEN** the result is `routing-not-found`

#### Scenario: Store failure is not a missing record
- **WHEN** the routing store fails while the record of `m-1` is read
- **THEN** the result is `store-failed`, and one `error` log entry names project `p-1` and message `m-1`

### Requirement: Routing issue links
While the current routing of a message is `attach` with named issues, the routing log SHALL hold one link per named issue from the message to the change. Recording and redirecting SHALL update the links in the transaction that stores the routing: links of the routing before that are not in the new one are removed, new ones are added. A redirect that asks to keep the links SHALL remove none. Links kept that way MUST NOT be removed by a later redirect of the message.

#### Scenario: Attach with issues stores links
- **WHEN** `m-1` is recorded as `attach` to `c-1` with issues `[12, 9]`
- **THEN** `c-1` is linked to issues 9 and 12

#### Scenario: Redirect moves the links
- **WHEN** `m-1` is then redirected to `attach` on `c-2` with issues `[12]`
- **THEN** `c-1` has no link and `c-2` is linked to issue 12

#### Scenario: Kept links outlive later redirects
- **WHEN** `m-1`, attached to `c-1` with issues `[12]`, is redirected to `c-2` with issues `[12]` keeping the links, and then to `reply`
- **THEN** `c-1` is linked to issue 12 and `c-2` is not

#### Scenario: Other decisions link nothing
- **WHEN** `m-2` is recorded as `reply` with issues `[12]`
- **THEN** the record holds the issues and no change is linked

#### Scenario: Rolled back routing leaves no link
- **WHEN** a caller's unit records `m-1` as `attach` with issues `[12]` and then throws
- **THEN** no link and no effect is stored

### Requirement: Routing issue link effects
Every link added or removed SHALL enqueue, in the same transaction, one `routing.issue-link` effect with the project, the change and the issue. Its key SHALL name the project, the message, the number of the routing entry, the change and the issue. A redirect that leaves a link as it was MUST enqueue none for it. The package MUST NOT call a forge.

#### Scenario: Redirect enqueues both sides
- **WHEN** `m-1`, attached to `c-1` with issues `[12]`, is redirected to `attach` on `c-2` with issues `[12]`
- **THEN** the redirect enqueued one effect for `c-1` and issue 12 and one for `c-2` and issue 12

#### Scenario: Same change enqueues nothing
- **WHEN** `m-1`, attached to `c-1` with issues `[12]`, is redirected to `attach` on `c-1` with issues `[12]`
- **THEN** no effect is enqueued and `c-1` is still linked to issue 12

### Requirement: Change issue links read
The routing log SHALL return in one call a map from change id to the issue numbers linked to it in a project, distinct and ascending, without changes that have none. It MUST run one store query, whatever the number of messages and changes, and SHALL be traced as span `routing.change-issues`.

#### Scenario: Links of several messages are merged
- **WHEN** `m-1` and `m-2` are attached to `c-1` with issues `[12]` and `[9, 12]`, and `m-3` of another project is attached to a change with issues `[5]`
- **THEN** the map of the first project holds only `c-1` with `[9, 12]`, read with one store query

### Requirement: Delivery can be stopped between Inputs
A delivery MAY carry a check that the service SHALL ask, with the Input, before it hands each Input. When the check answers no, the delivery SHALL end without an error, and that Input and every later one MUST stay `queued`.

#### Scenario: Check stops the batch
- **WHEN** two `signal`s are queued for a running session and a delivery runs whose check answers yes and then no
- **THEN** the first is `delivered`, the second stays `queued`, and the report names the first only

### Requirement: Writes stored with an Input
Enqueueing MAY carry a write of the caller. The service SHALL run it in the transaction that stores a new Input, before `input.queued` is published, and a failing write MUST store neither. A repeated idempotency key MUST NOT run it.

#### Scenario: Caller's write commits with the Input
- **WHEN** an Input is enqueued with a write, then again with the same key, and another Input with a write that throws
- **THEN** the first write is stored with its Input once, and the last enqueue stores nothing and publishes no event

### Requirement: Read an Input by its key
The Input queue SHALL read one Input by its idempotency key and return the stored Input with its current state, whatever its project, session or class, or `undefined` when no Input has that key. The read MUST run one store query, whatever the number of Inputs. It SHALL be traced as span `inputs.by-key`.

#### Scenario: Known key in one query
- **WHEN** 20 Inputs of project `p-1` are enqueued, the one with key `change:c-1:context` is delivered, and that key is read
- **THEN** that Input is returned with state `delivered`, exactly one store query ran for the read, and an `inputs.by-key` span was recorded

#### Scenario: Unknown key
- **WHEN** a key that no Input has is read
- **THEN** the result is `undefined`
