## MODIFIED Requirements

### Requirement: Incoming findings
`incomingFindings(changeId)` SHALL list every finding closed `moved-to-change` or `new-change` with that change as target, with its origin change, title, severity, location, evidence, suggested fix and reason. A finding SHALL reach the main session of its target change once: in that session's context Input (see `change-lifecycle` "Main session") or as one handoff Input, a `signal` with key `finding:<finding id>:handoff`, so that it does not end the wait after an interrupt, never both and never neither. The transaction that records the disposition SHALL store one outbox effect `reviews.handoff` for the finding, which the effects dispatcher retries; a failure MUST NOT undo the disposition. The effect SHALL enqueue the handoff when the target's main session has its context Input and neither that nor a handoff holds the finding, and SHALL be done without an Input when the target is closed, gone or not started, or when its main session has no context Input yet. After a main session was given its context, the service SHALL check every incoming finding of the change the same way, so that a finding recorded meanwhile is handed over.

#### Scenario: A new change gets the finding once
- **WHEN** a decision creates not-started change `c12` for `f1` and `c12` is started
- **THEN** `f1` appears once in `c12`'s context Input, its context package summary holds only the title and reasons, and no handoff Input is enqueued

#### Scenario: Target started before the disposition is recorded
- **WHEN** the effect created `c12` for `f1`, the user started `c12`, and the effect then records `new-change`
- **THEN** `c12`'s main session receives one handoff Input for `f1`

#### Scenario: Failed handoff keeps the disposition
- **WHEN** the handoff fake fails once for `f1` moved to started change `c9`, and the effects run again after the retry delay
- **THEN** `f1` stays closed `moved-to-change` and `c9`'s main session received one handoff Input

#### Scenario: Linked to a running change
- **WHEN** `f1` is moved to started change `c9` whose main session is `s-9`
- **THEN** the handoff fake received one Input for `s-9` with key `finding:f1:handoff`, and `incomingFindings(c9)` lists `f1`

#### Scenario: Context Input is found in one query
- **WHEN** the project has 20 Inputs of other sessions and the port is asked what the main session of `c9` holds, before and after its context Input is enqueued
- **THEN** it answers no context and then the context, each with exactly one query on the Inputs

#### Scenario: Stop right after the disposition
- **WHEN** `f1` is moved to started change `c9` and the app stops before any effect runs, and starts again
- **THEN** `c9`'s main session receives one handoff Input for `f1`

#### Scenario: Finding recorded while the context is written
- **WHEN** `c9` is started, its incoming findings are read, `f1` is then moved to `c9` and its effect runs before the context Input is stored
- **THEN** `c9`'s main session receives `f1` once

#### Scenario: Successor learns of an earlier finding once
- **WHEN** `s-9` has read the handoff of `f1` and is replaced by `s-10`
- **THEN** `s-10` holds `f1` in its context Input and receives no handoff for it

#### Scenario: Closed or removed target
- **WHEN** `c9` is merged, or its project removed, before the effect of `f1` runs
- **THEN** the effect is done and no Input is enqueued

#### Scenario: Handoff to an interrupted session
- **WHEN** `c9`'s main session waits after an interrupt and `f1` is moved to `c9`
- **THEN** the session holds the handoff and starts no turn

#### Scenario: Another text names the finding
- **WHEN** the notes in `c9`'s context mention the id of `f1`, which is moved to `c9` later
- **THEN** `c9`'s main session receives the handoff of `f1`
