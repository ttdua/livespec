## ADDED Requirements

### Requirement: User redirect
The service SHALL let the user redirect a routed user message to `reply`, to `attach` on a change, or to `shape` on an open Shaping or a new Shaping titled with 1 to 120 characters, and store the new routing as a redirect. It MUST refuse a message that is not a user message of the project with `message-not-found` and one without a routing record with `routing-not-found`. It SHALL run in span `orchestrator.redirect-message`.

#### Scenario: Message without routing is refused
- **WHEN** a user message without a routing record is redirected
- **THEN** the result is `routing-not-found`

#### Scenario: Orchestrator message is refused
- **WHEN** an orchestrator message is redirected
- **THEN** the result is `message-not-found`

### Requirement: User redirect to the same target
A redirect of a message not marked handed back SHALL change nothing when its target equals the current routing (same decision for `reply`, same change for `attach`, a current `shape` holding the message or any current `shape` for a titled one), except an unmarked current `reply`, which completes the answer as User redirect to an answer defines. A handed-back message's redirect is always applied, except a `reply` while its current routing is `reply`, which changes nothing.

#### Scenario: Same change changes nothing
- **WHEN** `msg-6`, routed `attach` to `c1`, is redirected to `attach` on `c1`
- **THEN** the stored record is returned, no Input is enqueued and no redirect is stored

#### Scenario: Handed-back message back to its change
- **WHEN** `msg-11`, routed `attach` to started change `c1` and handed back, is redirected to `attach` on `c1`
- **THEN** a redirect is stored, `c1`'s main session gets a new Input with the next attempt key, and the mark is cleared

#### Scenario: Replayed redirect to a new Shaping
- **WHEN** the redirect of `msg-8` to a new Shaping titled `Per-user limits` is sent twice
- **THEN** one Shaping `Per-user limits` exists and the record holds one redirect

### Requirement: User redirect effects
`attach` SHALL forward the message as Forwarding a message to a change defines; `shape` SHALL add it as Shape routing defines, a new Shaping with key `redirect:<projectId>:<messageId>:<n>` (`n` the routing attempt number). A refusal SHALL be returned with its code and store nothing. A redirect clears a hand-back mark and does not withdraw an earlier Input.

#### Scenario: Redirect a reply to a started change
- **WHEN** `msg-3`, routed `reply`, is redirected by the user to started change `c1` with main session `s1`
- **THEN** `s1` has one `instruction` Input with the message text and key `chat:p1:msg-3:2`, and the current routing of `msg-3` is `attach` to `c1`

#### Scenario: Redirect to a change not started
- **WHEN** `msg-4`, routed `reply`, is redirected to not-started change `c2`
- **THEN** `c2`'s context notes end with the message text and the current routing is `attach` to `c2`

#### Scenario: Redirect to a new Shaping
- **WHEN** `msg-5`, routed `attach` to `c1`, is redirected to a new Shaping titled `Per-user limits`
- **THEN** one Shaping `Per-user limits` exists with source `message msg-5`, the current routing of `msg-5` is `shape`, and the Input enqueued to `c1` is unchanged

#### Scenario: Redirect to an open Shaping
- **WHEN** `msg-9`, routed `reply`, is redirected to open Shaping `sh1`
- **THEN** `sh1` lists source `message msg-9` and the current routing is `shape`


#### Scenario: Closed change is refused
- **WHEN** a routed message is redirected to a merged change
- **THEN** the result is `change-closed` and the routing is unchanged

#### Scenario: Unknown targets are refused
- **WHEN** a routed message is redirected to a change of another project, and then to a declined Shaping
- **THEN** the results are `change-not-found` and `shaping-not-found` and the routing is unchanged

### Requirement: User redirect to an answer
A redirect to `reply` SHALL store the `reply` redirect, mark the message handed back at its new attempt with reason `The user asked for an answer, not a routing.`, and submit it to the conversation, for top-level and thread messages. A `reply` redirect of a message whose current routing is an unmarked `reply` SHALL complete the mark and submission; after the orchestrator has answered, such a late replay asks it once more. Restart and later routing follow Hand-back and Waking on user messages.

#### Scenario: Redirect to reply
- **WHEN** top-level `msg-10`, with only its original routing `attach` (attempt 2), is redirected to `reply`
- **THEN** the current routing is `reply`, `msg-10` is marked handed back, and the conversation receives it with request id `chat:p1:msg-10:3`

#### Scenario: Thread message redirected to reply
- **WHEN** a reply in the thread of started change `c1`, routed `attach` to `c1` by the application, is redirected to `reply`
- **THEN** the conversation receives it as a top-level message with the reason, and its current routing is `reply`

#### Scenario: Replayed answer redirect
- **WHEN** the redirect of `msg-10` to `reply` is sent twice before the orchestrator routes it
- **THEN** the record holds one `reply` redirect and the conversation received `msg-10` once

#### Scenario: Stop between the redirect and the mark
- **WHEN** a `reply` redirect of `msg-12` is stored, the process stops before the mark, and the user sends the same redirect again
- **THEN** `msg-12` is marked and the conversation receives it once

#### Scenario: Answer redirect after a restart
- **WHEN** a message is redirected to `reply` and the process stops before it is submitted, and the runtime starts
- **THEN** it is submitted once with its current attempt number
