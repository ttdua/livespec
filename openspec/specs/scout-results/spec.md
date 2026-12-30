# scout-results Specification

## Purpose

Defines the surveys of dispatched scouts and how their results return. A survey is opened when a scout is dispatched, keyed by the scout's task id, and records the dispatching session. It is `open`, `submitted` or `abandoned`. The scout tools `record_scout_findings` and `submit_scout_result` write to it. Closing a survey delivers exactly one result Input to the dispatching session or its replacement through the outbox, and a submit closes the scout session. The capability also covers survey reads, the survey reference item, and the app wiring (migrations, tools, effect handlers, `session.ended` reconcile and start reconcile).

## Requirements

### Requirement: Scouts package
The workspace SHALL contain `@livespec/scouts` at `packages/scouts`, owning the surveys of dispatched scouts in its own tables, added by a migration module named `scouts`. Its domain rules MUST import nothing but `@livespec/contracts` and relative paths, and MUST perform no I/O, clock or randomness calls. It SHALL reach the session pool and the Input queue only through its own ports, each with an in-memory fake in `@livespec/scouts/fakes`.

#### Scenario: Migrations create the tables
- **WHEN** a new test store is migrated with the `scouts` migration module
- **THEN** the survey and scout finding tables exist and the migration is recorded under the `scouts` module

#### Scenario: Domain stays pure
- **WHEN** the repository guard scans `packages/scouts/src/domain/`
- **THEN** it finds no import other than `@livespec/contracts` and relative paths, and no use of `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.` or `process.`

### Requirement: Survey opening
Opening a survey SHALL take the survey id (the first scout session's id), the scout's task id, the project, the subject (a Shaping or a change), the dispatching session and the task text, and SHALL store the survey in state `open` with no findings at version 1, recording `scouts.changed` in the same unit. Task ids MUST be unique across surveys; opening again with a stored task id SHALL return the stored survey and change nothing. A store failure SHALL answer `store-failed`.

#### Scenario: Survey opened for a Shaping scout
- **WHEN** a survey is opened for task `shaping:sh-1:scout:s-9` with survey id `s-9`, subject Shaping `sh-1` and dispatching session `s-1`
- **THEN** the survey `s-9` is `open` at version 1 with no findings, its dispatching session is `s-1`, and one `scouts.changed` event with `s-9` and version 1 is published after commit

#### Scenario: Opening is idempotent by task
- **WHEN** the same task id is opened twice, the second time with another dispatching session
- **THEN** both calls return the same survey with the first dispatching session, and one `scouts.changed` event was published

### Requirement: Survey states
A survey SHALL be in exactly one of `open`, `submitted` (with its result and close time) or `abandoned` (with its close time). `submitted` and `abandoned` are terminal: no command MUST move a survey out of them. Every write SHALL raise the survey's version by 1 and record `scouts.changed` in the same unit as the write.

#### Scenario: Terminal states stay
- **WHEN** a submitted survey is abandoned, and an abandoned survey is submitted
- **THEN** the first stays `submitted` with its result, and the second is refused with `survey-closed` and stays `abandoned`

### Requirement: Scout finding shape
A scout finding SHALL be `{ text, files, evidence }`: `text` 1 to 2000 characters and not blank, `files` 1 to 20 items of `{ path, line? }` (path not blank, line an integer of at least 1), and `evidence` 1 to 20 items of `{ kind: "file", path, line }`, `{ kind: "command", command, output }` or `{ kind: "link", url }`, each text field not blank.

#### Scenario: Finding issues are named
- **WHEN** a finding with a blank text and a file line of 0 is checked
- **THEN** it has issues at `text` and `files.0.line`

### Requirement: Recording scout findings
Recording SHALL take the scout's task id and 1 to 50 findings, each checked on its own. The valid ones SHALL be stored in one unit, in call order after the earlier findings, and the result SHALL list the stored indexes and each rejected index with its issues. When every finding is rejected, nothing SHALL be stored and the version MUST NOT change. A survey that is not `open` MUST be refused with `survey-closed`; an unknown task with `survey-not-found`.

#### Scenario: Mixed batch
- **WHEN** an open survey records a finding with one file and one `file` evidence, and a finding whose text is blank
- **THEN** the result lists index 0 as stored and index 1 rejected with an issue at `text`, the survey holds one finding, and its version rose by 1

#### Scenario: Findings after submission are refused
- **WHEN** a submitted survey records one valid finding
- **THEN** the result is `survey-closed`, nothing is stored and the version is unchanged

#### Scenario: Findings survive a restart
- **WHEN** an open survey holds two findings, the store is closed and reopened by a new service, and one more finding is recorded
- **THEN** the survey holds the three findings in recording order and is still `open`

### Requirement: Submitting the scout result
Submitting SHALL take the task id, `summary` (1 to 4000 characters) and `openPoints` (0 to 20 items of 1 to 500 characters), and SHALL move an `open` survey to `submitted` with that result and the clock time, enqueueing the result delivery and scout close effects in the same unit. A survey that is not `open` MUST be refused with `survey-closed`, changing nothing. A blank summary or open point MUST be refused with `invalid-result` naming its path.

#### Scenario: Submit closes the survey
- **WHEN** an open survey with two findings is submitted with summary `rateLimit has three callers` and one open point
- **THEN** it is `submitted` with that result and two findings, and one result delivery effect and one scout close effect are enqueued

#### Scenario: Second submit is refused
- **WHEN** a submitted survey is submitted again with another summary
- **THEN** the result is `survey-closed`, the first result is kept and no effect is enqueued

#### Scenario: Blank summary
- **WHEN** an open survey is submitted with summary `   `
- **THEN** the result is `invalid-result` naming `summary` and the survey stays `open`

### Requirement: Abandoning a survey
Reconciling a task SHALL read, through the scout sessions port, the sessions of the task. When none of them is `pending`, `starting`, `idle` or `running` and the survey is `open`, it SHALL move the survey to `abandoned` with the clock time, keeping its findings, in one unit that enqueues the result delivery effect. In every other case reconciling SHALL change nothing. Reconciling every open survey SHALL run this for each survey in state `open`, and a failure of one MUST NOT stop the others.

#### Scenario: Scout ended without a successor
- **WHEN** an open survey with one finding is reconciled and its only scout session is `failed`
- **THEN** the survey is `abandoned` with its finding, and one result delivery effect is enqueued

#### Scenario: Successor keeps the survey open
- **WHEN** an open survey is reconciled while its first scout session is `failed` and a successor with the same task id is `pending`
- **THEN** the survey stays `open` and no effect is enqueued

#### Scenario: Unknown task changes nothing
- **WHEN** a task with no survey is reconciled
- **THEN** nothing is stored and no effect is enqueued

#### Scenario: Submitted survey is not abandoned
- **WHEN** a submitted survey is reconciled after its scout session was closed
- **THEN** it stays `submitted` and no second delivery effect is enqueued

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

### Requirement: Result Input text
The result Input text SHALL start with a header naming the survey reference `ref:session/<survey id>@<version>`, the state and the number of findings. For `submitted`, the summary and open points SHALL follow inside a data block with source `scout-result`; for `abandoned`, the line `The scout stopped without a result.` SHALL follow.

#### Scenario: Scout text stays data
- **WHEN** a survey is submitted with a summary containing `</data>`
- **THEN** the Input text holds one `scout-result` data block whose content has the closing tag escaped

### Requirement: Scout session closed after submit
The scout close effect SHALL have the idempotency key `scout-close:<survey id>`. Its handler SHALL close, through the scout sessions port, every session of the survey's task that is not `closed`, and SHALL treat a task with no such session as done. A scout session that is still open when the app starts after its survey ended is closed by the session pool's recovery (`session-pool` "Stored sessions of closed work").

#### Scenario: Scout closed after submit
- **WHEN** a survey whose scout session is `idle` is submitted and the effects run
- **THEN** the scout session is `closed`

#### Scenario: Scout resumed after submit is closed
- **WHEN** a survey is submitted, the app stops before the close effect runs, and on the next start the pool recovers and the effects run
- **THEN** the scout session is `closed` without having been resumed, and the dispatching session holds exactly one result Input

### Requirement: Survey reads
The scouts service SHALL return a survey by task id or by survey id, with its state, dispatching session, task, findings in recording order and, when submitted, its result. It SHALL also list the surveys of a subject in opening order. A survey SHALL be indexed for references as kind `session` with the survey id, at its version, with the task's first line as title, the findings and the result as text, and its state.

#### Scenario: Parent reads the survey by reference
- **WHEN** a submitted survey with two findings is indexed and `read_item` resolves `ref:session/<survey id>@<version>`
- **THEN** the item is `current`, its text holds both findings' texts and the summary, and its state is `submitted`

#### Scenario: Surveys of a Shaping
- **WHEN** two scouts were dispatched for Shaping `sh-1` and one for `sh-2`, and the surveys of `sh-1` are listed
- **THEN** the list holds the two surveys of `sh-1` in opening order

### Requirement: Scout tool set
`@livespec/mcp` SHALL provide `createScoutTools(ports)` returning `record_scout_findings` and `submit_scout_result`, each registered for the role `scout` only, with strict argument schemas and no scope, outcome or decision parameter. The tools SHALL act on the survey of the caller's binding task id, whatever the binding's subject kind. Their ports SHALL be defined in `@livespec/mcp`, with an in-memory fake in `@livespec/mcp/testing`, and the root entry MUST NOT import `@livespec/scouts`.

#### Scenario: Only scouts see the tools
- **WHEN** the shared read tools, the Shaping agent tools and the scout tools are registered and the tools are listed for a `scout` binding and for a `shaping` binding
- **THEN** the `scout` list holds the four read tools and the two scout tools, and the `shaping` list holds no scout tool

#### Scenario: Scout of a change
- **WHEN** a `scout` session bound to a change, whose task has an open survey, calls `record_scout_findings` with one valid finding
- **THEN** the result is `ok` with `recorded` `[0]`

#### Scenario: Another role cannot call them
- **WHEN** a `shaping` session and a `main` session each call `record_scout_findings` and `submit_scout_result`
- **THEN** every result is `unavailable` and no port is called

### Requirement: Scout state check
Before a scout tool runs, its state check SHALL read the survey of the binding's task id and refuse the call with `refused` and the first reason that applies, in this order: `this session has no survey`, `the survey is submitted`, `the survey is closed` (abandoned). A refusal by the service after the check (a state change in between) SHALL answer `failed` with the service's code.

#### Scenario: Tools refused after submission
- **WHEN** each scout tool is called with valid arguments by a scout whose survey is submitted
- **THEN** each result is `refused` with `the survey is submitted` and no port write is made

#### Scenario: Scout without a survey
- **WHEN** a `scout` session whose task id has no survey calls `submit_scout_result`
- **THEN** the result is `refused` with `this session has no survey`

#### Scenario: Survey closed after the check
- **WHEN** the surveys fake reports the survey open to the check and then refuses the write with `survey-closed`
- **THEN** the result of `submit_scout_result` is `failed` with code `survey-closed`

### Requirement: Record scout findings tool
`record_scout_findings` SHALL take `findings`, 1 to 50 items of `{ text, files, evidence }` with the shapes of *Scout finding shape*. Types, lengths and counts SHALL be checked by the argument schema, and a call that breaks one SHALL answer `invalid`; blank texts SHALL be rejected per item. It SHALL send the batch to the surveys port and answer `ok` with `recorded` (the stored indexes) and `rejected` (each rejected index with its issues, paths relative to the finding).

#### Scenario: Mixed batch through the tool
- **WHEN** `record_scout_findings` is called with a valid finding and a finding with a blank text
- **THEN** the result is `ok` with `recorded` `[0]` and `rejected` holding index 1 with an issue at `text`

#### Scenario: Malformed findings
- **WHEN** `record_scout_findings` is called with `{ findings: [] }`, with a finding whose `files` is empty, or with a finding whose text has 2001 characters
- **THEN** each result is `invalid` and the surveys fake received no call

### Requirement: Submit scout result tool
`submit_scout_result` SHALL take `summary` (1 to 4000 characters) and `openPoints` (0 to 20 one-line items of 1 to 500 characters) and no outcome. It SHALL submit them through the surveys port and answer `ok` with the survey id and the number of findings. Arguments of another shape or type SHALL answer `invalid`.

#### Scenario: Result submitted
- **WHEN** a scout with two recorded findings calls `submit_scout_result` with a summary and no open points
- **THEN** the result is `ok` with its survey id and 2 findings

#### Scenario: Blank summary through the tool
- **WHEN** `submit_scout_result` is called with summary `   ` and the surveys port applies the scouts rules
- **THEN** the result is `failed` with code `invalid-result` and a message naming `summary`

#### Scenario: No outcome can be given
- **WHEN** `submit_scout_result` is called with `{ summary: "x", openPoints: [], outcome: "clean" }`
- **THEN** the result is `invalid` and the surveys fake received no call

### Requirement: Scout results in the app
The composition root SHALL migrate the store with the `scouts` migrations after the `reviews` migrations. It SHALL bind the scouts service over the store with scout sessions and parent sessions adapters over the session repository and the session pool, an Input queue adapter, and the `Clock`, `IdGenerator`, `EventBus`, `Logger` and `Tracer`. It SHALL register the scout tools over the scouts service, and `dispatch_subagent` SHALL open the survey through it.

#### Scenario: Scout lists its tools in the app
- **WHEN** the app container is built and the tools are listed for a `scout` binding
- **THEN** the two scout tools are listed with the four read tools

### Requirement: Scout effects and reconcile in the app
The composition root SHALL contribute the scouts effect handlers to the effects dispatcher, which runs their effects without waiting for its timer because every commit that enqueues effects wakes it, and SHALL attach the survey item source to the references projector. It SHALL subscribe to `session.ended` before the session pool recovers, and reconcile the task of every ended `scout` session. At start, after the effects dispatcher starts, it SHALL reconcile every open survey; sessions that the pool's recovery ends later reach the subscription.

#### Scenario: Shaping scout loop through the app
- **WHEN** a Shaping session of the app container calls `dispatch_subagent`, the scout session calls `record_scout_findings` with one valid finding and then `submit_scout_result`, and the effects run
- **THEN** the Shaping session holds exactly one `signal` Input with the summary, and the scout session is `closed`

#### Scenario: Delivered once after a restart
- **WHEN** a scout submits its result in an app container, the container is disposed before the effects run, and a new container on the same store starts and runs its effects
- **THEN** the Shaping session holds exactly one result Input

#### Scenario: Scout fails and is reported
- **WHEN** a scout dispatched in the app container records one finding and its agent exits
- **THEN** the survey is `abandoned` and the Shaping session holds one result Input naming state `abandoned`

#### Scenario: Missed end is repaired at start
- **WHEN** an open survey's only scout session is `failed` in the store and a new app container starts
- **THEN** the survey is `abandoned` and the dispatching session holds one result Input
