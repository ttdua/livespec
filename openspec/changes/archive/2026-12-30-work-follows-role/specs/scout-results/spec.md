## MODIFIED Requirements

### Requirement: Result delivery
The result delivery effect and its Input SHALL both have the key `scout-result:<survey id>`, giving at most one result Input per survey. The handler SHALL enqueue one `signal` Input for the session that holds the dispatching session's role (parent sessions port, see `session-pool` "Role holder"), in whatever state it is, so that a successor receives it. When the survey's change or Shaping is closed or no session is found, it SHALL enqueue nothing, log the survey id and finish.

#### Scenario: Shaping session receives the result
- **WHEN** a survey dispatched by Shaping session `s-1` is submitted and the effects run
- **THEN** `s-1` holds one queued `signal` Input with key `scout-result:<survey id>` whose text names the survey reference and holds the summary inside a `scout-result` data block

#### Scenario: Delivery runs twice
- **WHEN** the result delivery effect of one survey runs twice
- **THEN** the dispatching session holds exactly one result Input

#### Scenario: Replaced parent receives the result
- **WHEN** the dispatching Shaping session `s-1` was replaced by generation 2 session `s-3` before the survey was submitted, and the effects run
- **THEN** `s-3` holds the result Input and `s-1` holds none

#### Scenario: Failed parent keeps the result for its replacement
- **WHEN** the dispatching Shaping session `s-1` is `failed` with no replacement yet, the survey is submitted and the effects run, and `s-1` is then replaced by `s-3`
- **THEN** `s-3` receives the result Input once

#### Scenario: Abandoned survey is reported
- **WHEN** an abandoned survey with one finding is delivered
- **THEN** the dispatching session holds one `signal` Input naming state `abandoned`, one finding and the line `The scout stopped without a result.`

#### Scenario: Closed subject gets no Input
- **WHEN** the survey's Shaping was declined and the result delivery effect runs
- **THEN** no Input is enqueued, the effect is done, and one log line names the survey id

#### Scenario: Closed session of an open Shaping
- **WHEN** the dispatching session `s-1` of an active Shaping is `closed`, the survey is delivered, and `s-1` is then replaced by `s-3`
- **THEN** `s-3` receives the result Input once

### Requirement: Scout session closed after submit
The scout close effect SHALL have the idempotency key `scout-close:<survey id>`. Its handler SHALL close, through the scout sessions port, every session of the survey's task that is not `closed`, and SHALL treat a task with no such session as done. A scout session that is still open when the app starts after its survey ended is closed by the session pool's recovery (`session-pool` "Stored sessions of closed work").

#### Scenario: Scout closed after submit
- **WHEN** a survey whose scout session is `idle` is submitted and the effects run
- **THEN** the scout session is `closed`

#### Scenario: Scout resumed after submit is closed
- **WHEN** a survey is submitted, the app stops before the close effect runs, and on the next start the pool recovers and the effects run
- **THEN** the scout session is `closed` without having been resumed, and the dispatching session holds exactly one result Input
