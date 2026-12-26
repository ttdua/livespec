## MODIFIED Requirements

### Requirement: User redirect to an answer
A redirect to `reply` SHALL store the `reply` redirect, mark the message handed back at its new attempt with reason `The user asked for an answer, not a routing.`, and submit it to the conversation, for top-level and thread messages. A `reply` redirect of a message whose current routing is an unmarked `reply` SHALL complete the mark and submission; after the orchestrator has answered, such a late replay asks it once more. Only the call that sets the mark SHALL submit the message. A call that finds the message marked at its attempt or a later one MUST submit nothing and SHALL return the stored record. Restart and later routing follow Hand-back and Waking on user messages.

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

#### Scenario: Answer completed twice at once
- **WHEN** `msg-13` has an unmarked current `reply` at attempt 3 and two redirects to `reply` run at the same time, both before the mark is set
- **THEN** the conversation receives `msg-13` once at attempt 3 and both calls return the stored record

#### Scenario: Answer overtaken by a later redirect
- **WHEN** a redirect of `msg-14` to `reply` stored attempt 3, and `msg-14` is marked at attempt 4 before that call sets its mark
- **THEN** that call submits nothing at attempt 3 and returns the current record
