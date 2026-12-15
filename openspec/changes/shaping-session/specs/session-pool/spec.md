## ADDED Requirements

### Requirement: Shaping session source
The pool package SHALL provide Shaping sessions over the pool that read a Shaping only through a `ShapingSessionSource` port. For a Shaping and a generation the port SHALL answer the open request of its Shaping session and the text of its context, or nothing when the Shaping cannot have a session; on nothing, ensuring MUST open no session and enqueue no Input.

#### Scenario: A source without an answer opens nothing
- **WHEN** the source answers nothing for Shaping `sh-1` and its session is ensured
- **THEN** no session is opened and no Input is enqueued

### Requirement: Ensuring a Shaping session
Ensuring the session of a Shaping SHALL run one at a time per Shaping and MUST open none while a Shaping session of it is `pending`, `starting`, `idle` or `running`. Otherwise it SHALL open the next generation from the source's answer: generation 1 by opening, a later one by replacing the latest Shaping session, which keeps the work brief and moves the unread Inputs; a replaced session that had failed stays `failed`. The same Shaping and generation MUST give the same session.

#### Scenario: Ensuring twice opens one session
- **WHEN** the session of Shaping `sh-1` is ensured twice, concurrently
- **THEN** one Shaping session of generation 1 exists, opened with the source's request

#### Scenario: A failed session is replaced
- **WHEN** Shaping `sh-1`'s generation 1 session finished a turn, has a queued Input, then fails, and its session is ensured
- **THEN** a generation 2 Shaping session is opened with the same work brief and holds the queued Input, and generation 1 stays `failed`

### Requirement: Shaping session context
After ensuring, the live, pending or opened Shaping session SHALL hold the source's context, read for that session's generation, as an `instruction` with key `shaping:<shaping id>:context:<session id>`. It MUST NOT be enqueued when the session already holds a queued or delivered context Input of that Shaping, so each session gets the context once.

#### Scenario: The context is enqueued once
- **WHEN** the session of Shaping `sh-1` is ensured twice
- **THEN** its Shaping session holds one context `instruction`

#### Scenario: An unread context moves with the replacement
- **WHEN** a Shaping session fails before reading its context and its successor is opened
- **THEN** the successor holds the moved context and no second one

### Requirement: Shaping session failure cap
When the newest Shaping sessions of a Shaping form a run of three or more that are `failed` without a finished turn (the run ends at the first session that is not `failed` or finished a turn), ensuring MUST open none and SHALL log an error naming the Shaping and the count, unless the call asks for a retry; a retry SHALL ensure as if the cap were not reached.

#### Scenario: Three failures in a row stop the replacements
- **WHEN** Shaping `sh-1` has three Shaping sessions in a row that failed without finishing a turn, and its session is ensured
- **THEN** no session is opened and an error naming `sh-1` and the count 3 is logged

#### Scenario: A retry passes the cap once
- **WHEN** the same Shaping's session is ensured with a retry
- **THEN** generation 4 is opened

### Requirement: Closing a Shaping's sessions
Closing the sessions of a Shaping SHALL stop every session of that Shaping, of any role, that is `pending`, `starting`, `idle` or `running`; a failure to stop one SHALL be logged and MUST NOT stop the others.

#### Scenario: Closing stops the Shaping session and its scouts
- **WHEN** Shaping `sh-1` has a running Shaping session, a running scout and a closed scout, and its sessions are closed
- **THEN** the Shaping session and the running scout are `closed` and the closed scout is unchanged

#### Scenario: A failed stop does not stop the others
- **WHEN** Shaping `sh-1` has a running Shaping session and a running scout, stopping the Shaping session throws, and its sessions are closed
- **THEN** the scout is `closed` and one warning names the Shaping session
