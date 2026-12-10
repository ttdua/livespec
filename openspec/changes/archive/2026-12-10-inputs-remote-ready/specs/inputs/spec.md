## ADDED Requirements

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
Every `delivered`, `read`, `acknowledged` and `transferred` transition SHALL publish exactly one `input.state-changed` event with the Input's project, the input id, the session the transition concerns (the replacement session for a transfer) and the transition as `state`, after the store commits that transition. A transition that is not stored (a refused record, a repeat, a refusal) MUST publish nothing, and a failing event handler MUST NOT change the operation's result.

#### Scenario: Lifecycle publishes one event per transition
- **WHEN** an instruction is enqueued for a watched running session `s-1`, delivered, read when the turn completes, and acknowledged twice
- **THEN** after `input.queued`, one `input.state-changed` each is published for `delivered`, `read` and `acknowledged`, in that order, each with that input id and `s-1`

#### Scenario: Transfer publishes per moved Input
- **WHEN** session `s-1` has a queued and a delivered-but-unread Input and a read Input, and it is replaced by `s-2`
- **THEN** two `input.state-changed` events with state `transferred` and session `s-2` are published, one per moved Input, and none for the read Input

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
