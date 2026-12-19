## MODIFIED Requirements

### Requirement: Forwarding a message to a change
Forwarding a user message to a change SHALL, for a started change, ensure its main session and enqueue an `instruction` Input to it whose text is the stored message text unchanged, with key `chat:<projectId>:<messageId>:<n>` (`n` its routing attempt number); for a change not started it SHALL append the text unchanged to the change's context and store the routing record (or, for a handed-back message, the redirect) in the same transaction, so a replay cannot append it twice; Attach routing and Thread replies then record nothing more. A closed change MUST be refused with `change-closed`, and a refusal to ensure the main session SHALL be returned with its code. When the routing log answers `store-failed` while the message's routing attempt is read, the forward MUST be refused with `store-failed` and enqueue, append and record nothing; a store failure MUST NOT be taken as a message without a routing record.

#### Scenario: Same message id in two projects
- **WHEN** `msg-1` of `p1` is forwarded to started change `c1` and `msg-1` of `p2` to started change `c2`
- **THEN** each change's main session holds one Input with its own message text

#### Scenario: Forwarded text is unchanged
- **WHEN** `msg-4` with text `@[per-ip-cap](ref:change/c1@5) also cap /login at 10/min` is forwarded to change `c1`, started with main session `s1`
- **THEN** `s1` has one `instruction` Input with exactly that text and key `chat:p1:msg-4:1`

#### Scenario: Replay of a context append
- **WHEN** `msg-5` is routed `attach` to not-started change `c2` and the tool call runs again after a crash
- **THEN** `c2`'s context holds the text once and `msg-5` has one routing record

#### Scenario: Routing store fails while forwarding
- **WHEN** the routing log answers `store-failed` while `msg-6` is routed `attach` to started change `c1`
- **THEN** the result is `failed` with `store-failed`, `c1`'s main session has no Input for `msg-6` and no routing is recorded

### Requirement: Orchestrator package
The workspace SHALL contain `@livespec/orchestrator` at `packages/orchestrator` with a root entry (domain rules, service and port types), a `./server` entry (migrations of module `orchestrator`, SQLite repositories, services and tools), a `./runtime` entry (the pi-durable runtime, the orchestrator model source types and the isolated auth context) and a `./testing` entry (in-memory repositories, a fake model source over a scripted model, the repository contract suite). Importing the root or the `./server` entry MUST NOT load any `@earendil-works/*` module; only the composition root SHALL import the `./runtime` entry.

#### Scenario: Entries resolve
- **WHEN** the root, `./server`, `./runtime` and `./testing` entries of `@livespec/orchestrator` are imported
- **THEN** each import succeeds

#### Scenario: Server entry does not load pi-durable
- **WHEN** a fresh process imports only `@livespec/orchestrator/server`
- **THEN** no module of `@earendil-works/pi-durable` or any other `@earendil-works/*` package is loaded

#### Scenario: Only the composition root imports the runtime
- **WHEN** the repository guard scans `apps/` and `packages/`
- **THEN** every import of `@livespec/orchestrator/runtime` is in `apps/web/src/lib/server/composition/` or in tests

#### Scenario: Migrations create the tables
- **WHEN** a new test store is migrated with the `orchestrator` migration module
- **THEN** the chat message, chat reference, conversation and own-request tables exist and the migration is recorded under the `orchestrator` module

### Requirement: Thread replies
A user message in the thread of a change that is not closed SHALL be forwarded to that change by the application without the model and recorded as `attach` to it with reason `reply in thread`, the whole text as the only evidence and the Input when one was enqueued. A message in the thread of an open Shaping SHALL be added to it as a `message` source with version `1` and recorded as `shape` with reason `reply in thread`. A message whose thread change is closed, or whose Shaping is approved or declined, or whose forwarding is refused, SHALL be handed to the orchestrator as top-level. A thread message routed by the application MUST NOT be submitted to the conversation. A thread message stored but not routed when the process stopped SHALL be routed when the runtime starts. Finding those messages at start MUST read the chat store in pages of at most 100 messages and check against the routing log only the messages not yet known to be routed, so the number of store queries per page is fixed and, once a start has seen a thread reply routed, later starts run no query for it.

#### Scenario: Reply under a started change is forwarded verbatim
- **WHEN** change `c1` is started with main session `s1` and the user posts `use 429 not 503` in its thread
- **THEN** `s1` has one queued `instruction` Input whose text is exactly `use 429 not 503`, the message's routing record is `attach` to `c1` with that Input, and the conversation received no input

#### Scenario: Reply under a change not started amends its context
- **WHEN** change `c2` is not started and the user posts `cover the CLI too` in its thread
- **THEN** `c2`'s context notes end with `cover the CLI too`, no Input is enqueued, and the routing record is `attach` to `c2`

#### Scenario: Reply under a closed change goes to the orchestrator
- **WHEN** change `c3` is merged and the user posts in its thread
- **THEN** no routing record is written by the application and the message is handed to the orchestrator as top-level

#### Scenario: Thread reply after a restart
- **WHEN** a thread reply to started change `c1` is stored and the process stops before it is routed, and the runtime starts again
- **THEN** `c1`'s main session holds one Input for it and it has one routing record

#### Scenario: Restart cost does not grow with routed replies
- **WHEN** a project holds 1 routed thread reply, and then 1 000 routed thread replies, and one unrouted thread reply each time, and the runtime starts
- **THEN** the unrouted reply is routed both times, and the start after the replies were routed runs the same number of store queries in both cases

#### Scenario: Crash between the routing and the restart
- **WHEN** a thread reply has its routing record and its Input, the process stopped right after the routing log stored the record and before the orchestrator stored that it was routed, and the runtime starts twice
- **THEN** neither start adds an Input or a routing for it, and the second start runs the same number of store queries as a start with no thread reply

### Requirement: Waking on user messages
A top-level user message SHALL be submitted to the project's conversation as user input holding the message id, its text and its references, with request id `chat:<projectId>:<messageId>:<n>` (`n` its routing attempt number), so a repeated submission adds nothing. A busy conversation SHALL take it at its next tool round; an idle one SHALL start a run. A top-level message stored but not submitted when the process stopped, and a message marked handed back but not submitted at its current attempt number, SHALL be submitted when the runtime starts. The pending messages MUST be selected in the store (submitted attempt below the current attempt), read at start in pages of at most 100 messages, so the number of store queries does not grow with the number of messages already submitted.

#### Scenario: Idle conversation starts a run
- **WHEN** the conversation is idle and the user posts a top-level message
- **THEN** a run starts with that message as its input

#### Scenario: Busy conversation takes the message at the next round
- **WHEN** a run is working and the user posts a second top-level message
- **THEN** the message joins the running run after its current tool round and no second run is started for it

#### Scenario: Pending message after a restart
- **WHEN** a top-level message is stored, the process stops before it is submitted, and the runtime starts again
- **THEN** the message is submitted once

#### Scenario: Handed-back message after a restart
- **WHEN** a message is marked handed back and the process stops before it is submitted again, and the runtime starts
- **THEN** it is submitted with its current attempt number

#### Scenario: Pending read cost does not grow with submitted messages
- **WHEN** a project holds 1 submitted and routed top-level message, and then 1 000, and one pending message each time, and the pending submissions are read
- **THEN** both reads return only the pending message and run the same number of store queries

### Requirement: Every handled user message has one routing record
Once a user message has been routed by the application or handed to a run that ended, it SHALL have exactly one routing record; while it waits for an available model it MAY have none. A message is unrouted when it has no routing record or is marked handed back. When a run is about to answer and a user message submitted to it is unrouted, the runtime SHALL continue the run once with an instruction to route that message; if the run still ends with it unrouted, the application SHALL route it `reply` with reason `not routed by the orchestrator` (a record, or for a handed-back message a redirect that clears the mark). If the run fails, the application SHALL route each of its unrouted messages the same way with reason `orchestrator run failed` and post one orchestrator message saying the run failed. When the runtime starts and a project's conversation is idle, each message submitted to it that is still unrouted SHALL be routed the same way with reason `orchestrator run failed`, with one orchestrator message per project saying the run failed. Checking which messages of a run are unrouted MUST run a fixed number of store queries whatever the number of messages, and the start-up pass MUST read in pages of at most 100 only the submitted messages not yet known to be routed at their current routing attempt, so messages routed before the previous start add no query.

#### Scenario: Model routes the message
- **WHEN** the scripted model calls `route_message` with `reply` for `msg-1` and answers
- **THEN** `msg-1` has one routing record `reply` and the run was not continued

#### Scenario: Model forgets to route
- **WHEN** the scripted model answers twice without calling `route_message` for `msg-1`
- **THEN** the run was continued once, and `msg-1` has one routing record `reply` with reason `not routed by the orchestrator`

#### Scenario: Run fails
- **WHEN** the scripted model errors on the run handling `msg-2`
- **THEN** `msg-2` has one routing record `reply` with reason `orchestrator run failed` and one orchestrator message reports the failure

#### Scenario: Handed-back message left unrouted
- **WHEN** a handed-back message is submitted and the scripted model answers twice without routing it
- **THEN** its routing record gains a `reply` redirect and it is no longer marked handed back

#### Scenario: Unrouted check in fixed queries
- **WHEN** the unrouted messages among 1 and then 20 routed messages, some marked handed back, are checked
- **THEN** both checks return exactly the handed-back ones and run the same number of store queries

#### Scenario: Orphan pass cost does not grow with routed history
- **WHEN** an idle project holds 1 routed submitted message, and then 1 000, and one submitted unrouted message each time, and the runtime starts
- **THEN** the unrouted message is routed `reply` with reason `orchestrator run failed` both times, and both passes run the same number of store queries

### Requirement: Project status for the orchestrator
The package SHALL provide a status reader for a project subject that returns the project (kind `project`, its id and `owner/name` as title), its open requests, and as units its changes that are not closed and its open Shapings, each with its derived status; phase and status are empty and allowed actions are none. The composition root SHALL answer `get_status` of orchestrator bindings with it, reading the changes through the changes service's open change read, so it MUST run a fixed number of store queries whatever the number of closed changes.

#### Scenario: Status of the project
- **WHEN** project `p1` has a started change, a merged change, an open Shaping and one open question, and the orchestrator calls `get_status`
- **THEN** the result holds the project, the started change and the open Shaping with their statuses, the question, and not the merged change

#### Scenario: Closed changes add no query
- **WHEN** a project has 2 open changes and 1 closed change, and then the same open changes and 50 closed changes, and the orchestrator calls `get_status` each time
- **THEN** both results hold the same units and both calls run the same number of store queries
