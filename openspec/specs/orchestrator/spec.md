# orchestrator Specification

## Purpose

Defines `@livespec/orchestrator`: the project chat messages and their paged list read with routing records and widgets, and one pi-durable orchestrator conversation per project in its own SQLite file, isolated from the pi on the machine and offered only livespec tools (`route_message`, `post_chat_message`, `run_user_command`, `request_scope_decision` and the shared read tools). It wakes on top-level user messages and relays, writes notices without waking, forwards attached messages verbatim to changes, routes thread replies itself, reports an unavailable model in the chat, and guarantees that every handled user message ends with exactly one routing record.

## Requirements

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
- **THEN** the chat message, chat reference, conversation, own-request and issue label tables exist and the migration is recorded under the `orchestrator` module

### Requirement: Package import boundaries
Files under `packages/orchestrator/src/domain/` MUST import nothing but `@livespec/contracts`, the root entry of `@livespec/references` and relative paths and MUST NOT read a clock, randomness or the environment. Only files under `packages/orchestrator/src/runtime/` and `packages/orchestrator/tests/` MAY import a `@earendil-works/*` package.

#### Scenario: Guard holds
- **WHEN** the repository guard scans `packages/orchestrator/src/`
- **THEN** no file under `packages/orchestrator/src/` outside `src/runtime/` imports a `@earendil-works/*` package, and no file under `src/domain/` imports anything but `@livespec/contracts`, `@livespec/references` and relative paths or uses `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.` or `process.`

### Requirement: Chat messages
A chat message SHALL belong to one project and hold its id `msg-<sequence>` (sequence per project), its author (`user` or `orchestrator`), its text, the time from the `Clock`, its references (every chip in its text, in order), its widgets (orchestrator messages only), and optionally its thread (a change or a Shaping of the project) and the message it replies to. Text MUST be 1 to 20000 characters and not only whitespace, else `invalid-message`. Messages MUST NOT be changed or deleted once stored.

#### Scenario: User message is stored with its chips
- **WHEN** the user posts `please also cover @[per-ip-cap](ref:change/c1@5)` in project `p1`, which has no messages
- **THEN** message `msg-1` is stored with author `user`, that text and one reference `change c1 v5`

#### Scenario: Invalid text is refused
- **WHEN** the user posts a message of only spaces, and then one of 20001 characters
- **THEN** each result is `invalid-message` and nothing is stored

#### Scenario: Sequence numbers are per project
- **WHEN** two messages are posted in `p1` and one in `p2`
- **THEN** `p1` holds `msg-1` and `msg-2` and `p2` holds `msg-1`

### Requirement: Chat message events
Every stored chat message SHALL publish one `chat.message-posted` event with the project, the message id and the author after the store commits; a refused or repeated post MUST publish nothing.

#### Scenario: Post publishes one event
- **WHEN** the user posts a message, posts it again with the same idempotency key, and posts a blank message
- **THEN** one `chat.message-posted` event with author `user` is published

### Requirement: Posting a user message
Posting a user message SHALL take the project, the text, an optional thread, an optional reply target and an idempotency key; a repeated key in the project MUST return the stored message and store nothing. A thread or reply target not of the project, or a thread that differs from the reply target's thread, MUST be refused with `invalid-message`. A reply SHALL take its parent's thread. A message without a thread is top-level and SHALL be handed to the orchestrator; a message with a thread SHALL be routed as a thread reply.

#### Scenario: Same key returns the same message
- **WHEN** the user posts the same text twice with key `k1`
- **THEN** both results are the same message

#### Scenario: A reply takes the thread of its parent
- **WHEN** the orchestrator posted `msg-3` in the thread of change `c1`, and the user replies to `msg-3`
- **THEN** the user's message is stored with thread change `c1` and reply target `msg-3`

#### Scenario: Thread of another project is refused
- **WHEN** the user posts in `p1` with thread change `c9` of project `p2`
- **THEN** the result is `invalid-message` and nothing is stored

### Requirement: Routing attempt number
Every user message SHALL have a routing attempt number `n`: 1 while it has no routing record, and otherwise 1 plus the number of routing entries stored for it, where the original record and each redirect count as one entry. Keys and request ids that name an attempt SHALL use it, so each new attempt gets a fresh key and a replay of the same attempt reuses its key.

#### Scenario: Attempt numbers
- **WHEN** a message has no record, then has a record, then one redirect
- **THEN** its attempt numbers are 1, 2 and 3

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

### Requirement: Thread replies
A user message in the thread of a change that is not closed SHALL be forwarded to that change by the application without the model and recorded as `attach` to it with reason `reply in thread`, the whole text as the only evidence and the Input when one was enqueued. A message in the thread of an open Shaping SHALL be added to it with the sources Sources of a shaped message defines, without tags, and recorded as `shape` with reason `reply in thread`. A message whose thread change is closed, or whose Shaping is approved or declined, or whose forwarding or forge read is refused, SHALL be handed to the orchestrator as top-level. A thread message routed by the application MUST NOT be submitted to the conversation. A thread message stored but not routed when the process stopped SHALL be routed when the runtime starts. Finding those messages at start MUST read the chat store in pages of at most 100 messages and check against the routing log only the messages not yet known to be routed, so the number of store queries per page is fixed and, once a start has seen a thread reply routed, later starts run no query for it.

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

#### Scenario: Reply with an issue in a Shaping's thread
- **WHEN** the user posts a message with a chip of issue 12 in the thread of open Shaping `sh1`
- **THEN** `sh1` lists the message and issue #12 with its body, both without tags, and the message's routing record is `shape`

#### Scenario: Reply in a Shaping's thread while the forge fails
- **WHEN** the forge is unavailable and the user posts a message with a chip of issue 12 in the thread of `sh1`
- **THEN** `sh1` is unchanged and the message is handed to the orchestrator as top-level

### Requirement: One conversation per project
The runtime SHALL keep exactly one pi-durable conversation per project in its own SQLite file `orchestrator.db` in the data directory, separate from the app store's file and with pi-durable's tables prefixed `pi_`, created on the project's first use and found again after a restart. Concurrent first uses of one project MUST create one conversation.

#### Scenario: Conversation survives a restart
- **WHEN** project `p1` is woken, the runtime is closed and opened again on the same file, and `p1` is woken again
- **THEN** both wakes use the same conversation and the transcript holds the entries of both

#### Scenario: Concurrent first wakes
- **WHEN** two messages of a new project are posted at the same time
- **THEN** the project has one conversation

#### Scenario: Separate file
- **WHEN** the runtime has run with a data directory
- **THEN** `orchestrator.db` in that directory holds only tables whose names start with `pi_`, and the app store's file has no `pi_` table

#### Scenario: App writes during a run do not block
- **WHEN** the app store commits writes while a harness run is committing, with the store's busy timeout at its minimum
- **THEN** every write succeeds without `SQLITE_BUSY`

### Requirement: Only livespec tools
The harness SHALL install only the livespec orchestrator extension, and every conversation SHALL be offered exactly the tools `route_message`, `post_chat_message`, `run_user_command`, `request_scope_decision`, `get_status`, `read_item`, `search_project` and `read_forge`, so the orchestrator has no code, shell, edit or file tool. Its system prompt SHALL be the orchestrator role prompt and the `livespec-routing` skill text from `@livespec/prompts`.

#### Scenario: Only livespec tools
- **WHEN** a project's conversation agent is resolved
- **THEN** its tool names are exactly the eight livespec tools, and none is `bash`, `read`, `write` or `edit`

#### Scenario: Prompt from role prompts
- **WHEN** the system prompt of a project's conversation is rendered
- **THEN** it contains the orchestrator role prompt and the text of the `livespec-routing` skill

### Requirement: Isolated from the machine's pi
The orchestrator MUST NOT read the machine's pi configuration (`~/.pi`: auth, models, settings, extensions, skills). The package SHALL export an isolated auth context, whose environment lookup answers nothing for every name and whose file check answers `false` for every path, and every `Models` the model source gives MUST be built with it, so no provider key or credential comes from environment variables or ambient files.

#### Scenario: Environment keys are ignored
- **WHEN** `OPENAI_API_KEY` is set in the process environment and the isolated auth context is asked for it and for `~/.aws/credentials`
- **THEN** it answers no value and `false`

#### Scenario: Provider without a stored credential has no auth
- **WHEN** `OPENAI_API_KEY` is set and a `Models` built with the isolated auth context and an empty credential store checks the auth of provider `openai`
- **THEN** it reports no auth

### Requirement: Orchestrator model and effort
The harness SHALL take its models from the `OrchestratorModelSource` port, and each wake SHALL check the project's `orchestratorModel` through it and run the conversation with that model, thinking level `low` and at most 20 tool rounds per run. The port SHALL answer a ready model or `model-unavailable` with a reason `not-in-pool`, `unknown-provider` or `no-credential`; a wake of a project that no longer exists MUST do nothing. The composition root SHALL wire the orchestrator pool's model source (the `orchestrator-providers` capability) built with the isolated auth context.

#### Scenario: Two projects with different models
- **WHEN** projects `p1` and `p2` use models `acme/router-1` and `acme/router-2` and both are woken
- **THEN** each conversation runs with its own project's model

#### Scenario: Model and effort are configured
- **WHEN** project `p1` with orchestrator model `pi-ai`/`acme/router-1` is woken and the fake source serves it
- **THEN** the conversation runs with model `acme/router-1` and thinking level `low`

#### Scenario: Turn limit
- **WHEN** the scripted model keeps calling `get_status` without answering
- **THEN** the run ends after 20 tool rounds and its unrouted messages are routed `reply` with reason `orchestrator run failed`

#### Scenario: Removed project
- **WHEN** a project is removed and a relay for it arrives
- **THEN** nothing is submitted and no conversation is created

#### Scenario: Model change applies at the next wake
- **WHEN** the project's orchestrator model is changed between two wakes
- **THEN** the second wake runs with the new model

#### Scenario: App wiring before providers exist
- **WHEN** the app container has no registered orchestrator provider and no pool model, and its resolved orchestrator model source checks `pi-ai`/`anthropic/claude-opus-5`
- **THEN** the model source answers `not-in-pool`

#### Scenario: App wiring uses the orchestrator pool
- **WHEN** the app container has custom provider `local` with auth `none` serving pool model `local/m-1`, built-in provider `anthropic` without a stored key serving pool model `anthropic/claude-opus-5`, project `p1` uses `pi-ai`/`local/m-1` and project `p2` uses `pi-ai`/`anthropic/claude-opus-5`, and both projects are woken
- **THEN** the model source answers ready for the first project and `no-credential` for the second

### Requirement: Unavailable model
When the model source answers `model-unavailable`, the wake MUST start no run: pending top-level messages SHALL stay pending and relays SHALL be written as notices. The application SHALL post one orchestrator chat message saying the orchestrator is unavailable and why, and MUST NOT post another for the same reason until a wake succeeds. The next wake with an available model SHALL submit every pending message in order.

#### Scenario: Message waits for an available model
- **WHEN** the source reports `no-credential`, the user posts `msg-1` and `msg-2`, then the source serves the model and the user posts `msg-3`
- **THEN** one unavailable message naming the missing credential was posted, and the conversation received `msg-1`, `msg-2` and `msg-3` in that order

#### Scenario: Unavailable message is not repeated
- **WHEN** the source reports `no-credential` for three wakes in a row
- **THEN** exactly one unavailable message is posted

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

### Requirement: Relays
The service SHALL relay to the project's conversation, as input that wakes it, every `request.opened`, `change.merged` and `change.abandoned` event of the project, with request id `relay:<event id>`, and every change report passed to `relay(projectId, { reportId, changeId, kind, summary })` with `kind` `ready`, `blocked` or `failed`, with request id `relay:<projectId>:<reportId>`. A repeated relay MUST add nothing. Relay texts SHALL carry ids, kinds and references only. While the model is unavailable, a relay SHALL be written as a notice instead and never wakes the conversation later. A `request.opened` for a request that `request_scope_decision` opened MUST NOT be relayed; the service SHALL remember the ids of the requests it opened. A report's `summary` is not copied into the relay text.

#### Scenario: Request relay wakes the orchestrator
- **WHEN** a `request.opened` event for a question about change `c1` is published while the conversation is idle
- **THEN** a run starts whose input names the request and the change

#### Scenario: Repeated relay
- **WHEN** the same `change.merged` event is delivered twice
- **THEN** the conversation received one input for it

#### Scenario: Report relay
- **WHEN** `relay` is called twice with report `r1`, change `c1`, kind `blocked`
- **THEN** the conversation received one input naming `c1` and `blocked`

#### Scenario: Relay while unavailable
- **WHEN** the model source reports `no-credential` and a `change.merged` event is published, then the model becomes available
- **THEN** the transcript holds a notice for the merge, and no run was started for it

#### Scenario: Own scope decision is not relayed
- **WHEN** the orchestrator opens a scope decision through `request_scope_decision`
- **THEN** no relay input is submitted for its `request.opened` event

### Requirement: Notices
The service SHALL write every `change.started`, `change.phase-entered`, `change.paused`, `change.resumed`, `shaping.opened`, `shaping.approved` and `project.settings-changed` event of the project into its conversation as a notice entry, which MUST NOT start a run and is seen by the model at its next run. A notice for a project without a conversation SHALL create it.

#### Scenario: Notice creates the conversation
- **WHEN** a `change.started` event is published for a project that has no conversation
- **THEN** the project has one conversation holding that notice and no run started

#### Scenario: Notice does not wake
- **WHEN** a `change.phase-entered` event is published while the conversation is idle
- **THEN** the transcript holds a notice entry for it and no run starts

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

### Requirement: Tool bindings
The runtime SHALL call every tool through the tool registry's dispatcher with a binding of role `orchestrator`, the project as subject, session id `orchestrator:<projectId>` and, as task id, the pi-durable task id of that tool call, so validation, state checks, tracing and audit are the same as for MCP calls. A call whose arguments do not match the tool schema is refused by the harness before dispatch: the model gets the validation error and the call is not audited.

#### Scenario: Tool call is audited
- **WHEN** the scripted model calls `route_message`
- **THEN** the audit log holds one record with role `orchestrator`, the project and tool `route_message`

### Requirement: Routing tool
`route_message` SHALL take `messageId`, `decision` (`reply`, `command`, `attach` or `shape`), `reason` (1 to 500 characters), `evidence` (1 to 10 quotes of 1 to 500 characters), `target` (a reference text; required for `attach`, optional for `shape`), `title` (1 to 120 characters; required for `shape` without a target), `issues` (optional, 0 to 20 distinct issue numbers, see Named issues of a message) and `tags` (optional, distinct capability tags, used by `shape` only). It MUST refuse with `message-not-found` a message that is not a user message of the project and with `invalid-routing` a quote that does not occur in the message text. `reply` and `command` SHALL only record the routing.

#### Scenario: Evidence must quote the message
- **WHEN** `route_message` is called for `msg-1` with text `pause per-ip-cap` and evidence `["stop everything"]`
- **THEN** the result is `failed` with `invalid-routing` and nothing is recorded

#### Scenario: Orchestrator message cannot be routed
- **WHEN** `route_message` is called for a message posted by the orchestrator
- **THEN** the result is `failed` with `message-not-found`

#### Scenario: Unknown tag is refused
- **WHEN** `route_message` is called with tags `["cooking"]`, and then with tags `["backend", "backend"]`
- **THEN** both results are `invalid` and nothing is recorded

### Requirement: Routing once
A call of `route_message` for a message marked handed back SHALL be handled as in Hand-back, even when the decision and target equal its current routing. For any other message that already has a routing record, it SHALL answer `ok` with the stored record when the requested decision and target equal its current routing and `issues` is left out or holds the same numbers, so a replayed call succeeds, and MUST otherwise be refused with `already-routed`, except for a handed-back message (see Hand-back).

#### Scenario: Different second routing is refused
- **WHEN** `msg-1` is routed `reply` and then `route_message` is called for it with `shape`
- **THEN** the second call is `failed` with `already-routed`

#### Scenario: Replay after a crash
- **WHEN** an `attach` of `msg-4` to `c1` stored its Input and its routing, the process stopped before the tool result was stored, and the call runs again
- **THEN** the result is `ok` with the stored record, the session holds one Input for `msg-4`, and the message has one routing record

#### Scenario: Replay after the Input but before the routing
- **WHEN** an `attach` of `msg-4` to `c1` stored its Input, the process stopped before the routing was recorded, and the call runs again
- **THEN** the session holds one Input for `msg-4` and the message has one routing record with that Input

#### Scenario: Different issues are refused
- **WHEN** a message routed `attach` to `c1` without issues is routed `attach` to `c1` again with issues `[12]`
- **THEN** the second call is `failed` with `already-routed` and `c1` is not linked to issue 12

### Requirement: Attach routing
`route_message` with `attach` SHALL resolve `target` to a change of the project (otherwise `change-not-found`), forward the message to it, and record the routing with the change, the named issues and, when one was enqueued, the Input. The issue links SHALL be stored with the routing in one transaction. The forwarded text MUST NOT gain text read from the forge. A refused forward SHALL be returned with its code and nothing recorded.

#### Scenario: Attach records the Input
- **WHEN** `msg-4` is routed `attach` to change `c1`, started with main session `s1`
- **THEN** `s1` has one `instruction` Input with the message text and the routing record of `msg-4` is `attach` to `c1` with that Input

#### Scenario: Closed change is refused
- **WHEN** a message is routed `attach` to a merged change
- **THEN** the result is `failed` with `change-closed`, no Input is enqueued and no routing is recorded

#### Scenario: Attach to a change not started links its issues
- **WHEN** a message is routed `attach` to not-started change `c2` with issues `[12]`
- **THEN** `c2`'s context holds the message text once and `c2` is linked to issue 12

#### Scenario: Refused attach links nothing
- **WHEN** a message is routed `attach` to a merged change with issues `[12]`
- **THEN** the result is `failed` with `change-closed` and no link is stored

### Requirement: Shape routing
`route_message` with `shape` SHALL, when `target` names an open Shaping of the project, add the message's sources to it (see Sources of a shaped message); otherwise it SHALL open a Shaping with `title`, those sources and idempotency key `route:<projectId>:<messageId>`. Every source the call adds SHALL carry the given `tags`, or none when they are left out. A target that is not an open Shaping of the project MUST be refused with `shaping-not-found`; Shapings refusals SHALL be returned with their code and nothing recorded. A replayed call SHALL add no duplicate source, since the Shapings service skips a source equal in kind, reference and version.

#### Scenario: New Shaping from a message
- **WHEN** `msg-5` is routed `shape` with title `Rate limits for the API`
- **THEN** one Shaping titled `Rate limits for the API` exists with source `message msg-5` version `1`, and the routing record of `msg-5` is `shape`

#### Scenario: Add to an open Shaping
- **WHEN** `msg-6` is routed `shape` with target the open Shaping `sh1`
- **THEN** `sh1` lists source `message msg-6` and no new Shaping is opened

#### Scenario: Tags reach every source
- **WHEN** a message with a chip of issue 12 is routed `shape` with a title and tags `backend` and `security-review`
- **THEN** the message source and the issue source both carry `backend` and `security-review`

### Requirement: User commands
`run_user_command` SHALL take `messageId` (the user message that asked for it), `action` (`start`, `pause`, `resume`, `interrupt` or `set-priority`), `target` (a change reference of the project) and, for `set-priority`, `priority`. It MUST refuse with `message-not-found` a message that is not a user message of the project and with `change-not-found` a target that is not a change of the project; it SHALL perform the action through the changes service as actor `user` and return the change's new state, or the service's refusal with its code.

#### Scenario: Pause asked by the user
- **WHEN** the user wrote `pause per-ip-cap` as `msg-7` and `run_user_command` pauses that change citing `msg-7`
- **THEN** the change is paused with actor `user` and the result is `ok`

#### Scenario: Command without a user message is refused
- **WHEN** `run_user_command` cites an orchestrator message
- **THEN** the result is `failed` with `message-not-found` and the change is unchanged

### Requirement: Scope decision requests
`request_scope_decision` SHALL take `messageId`, `target` (a started change of the project), `ask`, `whyNow`, `amendCost` and `newChangeCost` (each 1 to 1000 characters). It SHALL open a `scope-decision` request about that change with the origin read from the change, the options `amend` (label `Amend this change`) and `new-change` (label `Open a new change`) carrying those costs as consequences, if-not-answered not blocking with the text `The correction waits; the change continues in its current scope.`, as evidence the change's reference plus every reference chip of the message, and idempotency key `scope:<projectId>:<messageId>`. A message that is not a user message of the project MUST be refused with `message-not-found`, a target that is not a change of the project with `change-not-found`, a change not started with `not-started` and a closed change with `change-closed`; refusals of the requests service SHALL be returned with their code.

#### Scenario: Scope decision is opened once
- **WHEN** `request_scope_decision` is called twice for `msg-8` on started change `c1` in `build`
- **THEN** one `scope-decision` request about `c1` with origin `build` exists with options `amend` and `new-change` and evidence including `c1`, and both calls return its id

#### Scenario: Incomplete request is refused
- **WHEN** `request_scope_decision` is called for a message holding a chip to an item that does not exist
- **THEN** the result is `failed` with the requests service's code and no request exists

### Requirement: Orchestrator chat messages
`post_chat_message` SHALL store an orchestrator message with `text`, optional `widgets` (0 to 20 reference texts), an optional `replyTo` user message of the project and an optional `thread` (a change or Shaping reference of the project); invalid input MUST be refused with `invalid-message` naming each wrong field. The binding's task id SHALL be its idempotency key, so a replayed call stores one message.

#### Scenario: Message with a widget in a thread
- **WHEN** the orchestrator posts `per-ip-cap is ready for review` with widget `ref:change/c1@6` in the thread of change `c1`
- **THEN** the message is stored with author `orchestrator`, that widget and thread `c1`

#### Scenario: Invalid widget is refused
- **WHEN** the orchestrator posts a message with widget `chg:c1`
- **THEN** the result is `failed` with `invalid-message` naming `widgets.0` and nothing is stored

#### Scenario: Replayed post stores once
- **WHEN** `post_chat_message` runs twice with the same task id
- **THEN** one message is stored and both calls return it

### Requirement: Project status for the orchestrator
The package SHALL provide a status reader for a project subject that returns the project (kind `project`, its id and `owner/name` as title), its open requests, and as units its changes that are not closed and its open Shapings, each with its derived status and, when it has any, its issue numbers in ascending order: for a change the issues linked to it by a routing or an approved Shaping, for a Shaping its issue sources; phase and status are empty and allowed actions are none. The composition root SHALL answer `get_status` of orchestrator bindings with it, reading the changes through the changes service's open change read, so it MUST run a fixed number of store queries whatever the number of closed changes.

#### Scenario: Status of the project
- **WHEN** project `p1` has a started change, a merged change, an open Shaping and one open question, and the orchestrator calls `get_status`
- **THEN** the result holds the project, the started change and the open Shaping with their statuses, the question, and not the merged change

#### Scenario: Closed changes add no query
- **WHEN** a project has 2 open changes and 1 closed change, and then the same open changes and 50 closed changes, and the orchestrator calls `get_status` each time
- **THEN** both results hold the same units and both calls run the same number of store queries

#### Scenario: Status names the issues being handled
- **WHEN** an open Shaping has issue sources #15 and #12, change `c1` is linked to issue 7 by an attached message, change `c2` has no issue, and the orchestrator calls `get_status`
- **THEN** the Shaping's unit has issues `[12, 15]`, `c1`'s has `[7]` and `c2`'s has none

### Requirement: Hand-back
The service SHALL let a change hand a forwarded user message back with a reason: the message SHALL be marked handed back at its current routing attempt number and submitted to the conversation as a top-level message with the reason. It is marked while that number equals its current routing attempt number, so the next stored redirect clears the mark. While marked, `route_message` for it SHALL append a redirect to its routing record instead of a new record, forwarding with its current routing attempt number for `attach`. Its submission to the conversation SHALL use its current routing attempt number, so it is never dropped as a repeat. A message whose current routing is not `attach`, or that is already marked, MUST be refused with `not-attached`.

#### Scenario: Hand-back of a message not attached
- **WHEN** a message routed `reply` is handed back, and an attached message is handed back twice
- **THEN** the first and the third calls are refused with `not-attached`

#### Scenario: Handed-back message is routed elsewhere
- **WHEN** `msg-4`, routed `attach` to `c1`, is handed back with reason `needs a new change`, and the orchestrator routes it `shape`
- **THEN** `msg-4` has one routing record whose redirects end with `shape`

#### Scenario: Handed-back message is attached to another change
- **WHEN** `msg-4`, routed `attach` to `c1`, is handed back and the orchestrator routes it `attach` to started change `c2` with main session `s2`
- **THEN** `s2` has one Input with the message text and key `chat:p1:msg-4:2`, and the current routing is `attach` to `c2`

#### Scenario: Handed-back message reaches the conversation again
- **WHEN** top-level `msg-9`, submitted with request id `chat:p1:msg-9:1` and routed `attach`, is handed back
- **THEN** the conversation receives it again with request id `chat:p1:msg-9:2`

### Requirement: Tools never wait
Every orchestrator tool SHALL return its result in the same call: no tool sleeps, parks on a signal or waits for a task, a session or the user.

#### Scenario: Run ends after the tools return
- **WHEN** the scripted model calls each of the eight tools once and answers
- **THEN** the run ends and the conversation is idle with no sleeping or waiting task

### Requirement: Chat list read
The service SHALL list a project's chat messages newest first, by page, from an optional cursor and a limit of 1 to 100 (default 50), and only the messages of one change's or Shaping's thread when a thread is given. Each entry SHALL hold the message with its references and widgets and, for a user message, its routing record with redirects and current routing (`undefined` when not routed). The result SHALL carry the next page's cursor, absent on the last page. A cursor that does not decode MUST be refused with `invalid-cursor`, a limit out of range with `invalid-page`.

#### Scenario: Two pages
- **WHEN** project `p1` holds 30 messages and is listed with limit 20, then with the returned cursor
- **THEN** the first page holds messages 30 down to 11 with a cursor, and the second holds 10 down to 1 without one

#### Scenario: Routing in the list equals the routing log
- **WHEN** a routed and redirected user message is listed
- **THEN** its entry's routing record equals the one the routing log returns for that message

#### Scenario: Bad cursor and limit
- **WHEN** the list is read with cursor `%%%`, and then with limit 0
- **THEN** the results are `invalid-cursor` and `invalid-page`

#### Scenario: Messages of one thread
- **WHEN** a project holds 3 messages in the thread of Shaping `sh-1`, 2 in another thread and 4 without a thread, and is listed with thread `sh-1` and limit 2, then with the returned cursor
- **THEN** the pages hold the newest 2 and then the oldest message of that thread, and no other message

### Requirement: Chat list query budget
The chat list read MUST run at most four store queries whatever the page size (page, references and widgets, routing records), and SHALL be traced as span `orchestrator.list-messages`.

#### Scenario: Fixed number of queries
- **WHEN** a page of 1 message and a page of 20 messages with routing records and widgets are listed
- **THEN** each read runs at most four store queries

### Requirement: Orchestrator persistence
Chat messages, their references and widgets, and the project conversations SHALL be stored in the `orchestrator` module tables of the app store, and the SQLite and in-memory repositories MUST pass the same repository contract suite.

#### Scenario: Repositories pass the contract
- **WHEN** `task test:unit` runs
- **THEN** the repository contract suite passes against the SQLite and in-memory repositories

### Requirement: Orchestrator tracing and logs
Every service command and read SHALL run in a span `orchestrator.<name>` with the project id, refusals SHALL set `error.code`, and logs MUST carry ids and codes only, never message text, reasons or evidence.

#### Scenario: Logs carry no text
- **WHEN** a user message with text `secret plan` is posted and routed
- **THEN** no log entry contains `secret plan`

### Requirement: Orchestrator lifetime
The composition root SHALL open the runtime once per app on `orchestrator.db` in the data directory, resume unfinished runs, submit pending messages, and MUST close the harness and its storage and release its event subscriptions when the container is disposed.

#### Scenario: Dispose closes the runtime
- **WHEN** the app container is disposed
- **THEN** the harness and its storage are closed and the event subscriptions are released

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
`attach` SHALL forward the message as Forwarding a message to a change defines; `shape` SHALL add it as Shape routing defines, a new Shaping with key `redirect:<projectId>:<messageId>:<n>` (`n` the routing attempt number), without tags. For a redirect to `shape`, an empty list of named issues SHALL count as no list, so the issues of the message become `issue` sources that a brief can cover. A refusal SHALL be returned with its code and store nothing. A redirect clears a hand-back mark and does not withdraw an earlier Input.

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

#### Scenario: Redirect to a Shaping carries the issue
- **WHEN** a message with a chip of issue 12, routed `reply`, is redirected by the user to a new Shaping
- **THEN** the Shaping has the message and issue #12 with its body as sources, without tags

#### Scenario: User shapes an issue the orchestrator set aside
- **WHEN** a message with a chip of issue 12, routed `reply` with issues `[]`, is redirected by the user to a new Shaping
- **THEN** the Shaping has issue #12 as an `issue` source

#### Scenario: Redirect to a Shaping while the forge fails
- **WHEN** the forge is unavailable and that message is redirected to a new Shaping
- **THEN** the result is `unavailable`, no Shaping exists and the routing is unchanged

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

### Requirement: Sources of a shaped message
A message added to a Shaping SHALL give these sources, in this order: the message as a `message` source with version `1` and its text as content; then one source for each distinct issue or pull request chip of the message, in order. The application SHALL read each chip's item from the project's forge. A chip whose id is not a positive integer SHALL give no source.

#### Scenario: Issue chip becomes a source with its body
- **WHEN** `msg-5` with a chip of issue 12, titled `Per-IP cap` with body `Limit requests per IP` on the forge, is routed `shape` with title `Rate limits`
- **THEN** the new Shaping has the source `message msg-5` with the message text as content, then issue source #12 titled `Per-IP cap` with content `Limit requests per IP`

### Requirement: Source of a forge item
An issue SHALL become an `issue` source with its number, its title, and its body as content, left out when empty. When the message's named issues are given and do not hold it, it SHALL become a `reference` source with ref `issue/<number>` instead, so approving the Shaping writes nothing on an issue named only for comparison.

#### Scenario: Issue named for comparison is a reference
- **WHEN** a message `fix #12 like #7` with chips of issues 12 and 7 is routed `shape` with a title and issues `[12]`
- **THEN** the Shaping has issue source #12 and `reference` source `issue/7`, and no `issue` source #7

### Requirement: Reference source of a forge item
A pull request SHALL become a `reference` source with ref `pull-request/<number>`. A `reference` source of an issue or pull request SHALL have as content the title and, when not empty, the body.

#### Scenario: Pull request chip becomes a reference source
- **WHEN** a message with a chip of pull request 30, titled `Add cap`, is routed `shape`
- **THEN** the Shaping has a `reference` source `pull-request/30` whose content starts with `Add cap`, and no `issue` source

### Requirement: Version of a forge source
The version of a source read from the forge SHALL be the first 16 hexadecimal characters of a SHA-256 hash of the title and body, so it changes exactly when one of them changes. Content over 20 000 characters SHALL be cut to that length, the last character being `…`.

#### Scenario: Edited issue is a new version
- **WHEN** issue 12 is a source of open Shaping `sh1`, its body is edited on the forge, and another message with its chip is routed `shape` to `sh1`
- **THEN** `sh1` lists issue #12 once, with the new body and another version

#### Scenario: Unchanged issue is not added again
- **WHEN** issue 12 is a source of `sh1` and another message with its chip is routed `shape` to `sh1` while the issue is unchanged
- **THEN** `sh1` gains the message as a source and no new version of issue #12

#### Scenario: Long body is cut
- **WHEN** a message with a chip of an issue whose body has 20 001 characters is routed `shape`
- **THEN** the source's content is the first 19 999 characters followed by `…`

### Requirement: Forge failures while shaping
Every chip SHALL be read before anything is stored. When a read fails, the routing MUST be refused with the forge's code and MUST open no Shaping, add no source and record nothing. A message without an issue or pull request chip MUST NOT read the forge.

#### Scenario: Unavailable forge creates nothing
- **WHEN** a message with chips of issues 12 and 15 is routed `shape` with a title and the forge answers `unavailable` for issue 15
- **THEN** the result is `failed` with `unavailable`, no Shaping exists and the message has no routing record

#### Scenario: Message without a chip does not need the forge
- **WHEN** the forge is unavailable and a message without an issue or pull request chip is routed `shape` with a title
- **THEN** the Shaping is opened

### Requirement: Limits of the forge read
The title, the target and the number of chips SHALL be checked before the forge is read. A message with more than 20 distinct issue and pull request chips MUST be refused with `invalid-routing`. Reading the chips of one message MUST take at most 10 seconds in total; after that the read SHALL count as `unavailable`.

#### Scenario: Too many chips
- **WHEN** a message with chips of 21 issues is routed `shape`
- **THEN** the result is `failed` with `invalid-routing` and the forge was not read

#### Scenario: Forge that does not answer
- **WHEN** a message with a chip of issue 12 is posted in the thread of open Shaping `sh1` and the forge never answers
- **THEN** after 10 seconds the message is handed to the orchestrator as top-level and `sh1` is unchanged

#### Scenario: Closed target is refused before the forge is read
- **WHEN** the forge is unavailable and a message with a chip is routed `shape` to a declined Shaping
- **THEN** the result is `failed` with `shaping-not-found`

### Requirement: Forge read of a repeated routing
When a message without a routing record is already held by the target Shaping, the forge MUST NOT be read and only the routing is recorded; a message routed again SHALL always be read for.

#### Scenario: Replay after the sources were stored
- **WHEN** a reply with a chip of issue 12 in the thread of `sh1` was stored as a source, the process stopped before its routing was recorded, and the runtime starts while the forge is unavailable
- **THEN** the message's routing record is `shape` and `sh1` is unchanged

#### Scenario: Routed back to the same Shaping
- **WHEN** a message with a chip of issue 12, routed `shape` to `sh1` with issues `[]`, is redirected by the user to a change and then back to `sh1`
- **THEN** `sh1` has issue #12 as an `issue` source

### Requirement: Named issues of a message
`route_message` MAY name in `issues` the issues the request asks to handle. Each MUST be an issue chip of the message, else the call is refused with `invalid-routing`. The routing entry SHALL store them for every decision.

#### Scenario: Only named issues are linked
- **WHEN** a message `fix #12 like #7` with chips of issues 12 and 7 is routed `attach` to change `c1` with issues `[12]`
- **THEN** `c1` is linked to issue 12 and not to issue 7

#### Scenario: Issue outside the message is refused
- **WHEN** a message with a chip of issue 12 is routed with issues `[13]`, and another with a chip of pull request 30 with issues `[30]`
- **THEN** both results are `failed` with `invalid-routing` and nothing is recorded

### Requirement: Named issues of a message routed again
When a message is routed again without `issues`, by the tool, by a user redirect or by the application, the new entry SHALL keep the issues of the current one; a given list, also an empty one, SHALL replace them. An empty list says that no issue is to be handled and SHALL be kept apart from no list. A reply in a thread that the application routes names none.

#### Scenario: User redirect keeps the named issues
- **WHEN** a message routed `reply` with issues `[12]` is redirected by the user to change `c1`
- **THEN** `c1` is linked to issue 12

#### Scenario: Named issues survive an answer
- **WHEN** a message routed `attach` to `c1` with issues `[12]` is redirected by the user to `reply`, answered by the orchestrator without `issues`, and then redirected by the user to change `c2`
- **THEN** `c2` is linked to issue 12 and `c1` is not

### Requirement: Links of a message routed elsewhere
Routing an attached message to another change, a Shaping or an answer SHALL remove its issue links to the change it leaves, unless that change is closed. A hand-back alone MUST NOT remove a link; the next routing does.

#### Scenario: Redirect takes the link back
- **WHEN** a message attached to open change `c1` with issues `[12]` is redirected to `shape`
- **THEN** `c1` is not linked to issue 12

#### Scenario: Hand-back keeps the link until the message is routed
- **WHEN** a message attached to open change `c1` with issues `[12]` is handed back, and the orchestrator then routes it `attach` to `c2`
- **THEN** after the hand-back `c1` is linked to issue 12, and after the routing only `c2` is

#### Scenario: A closed change keeps its links
- **WHEN** a message attached to change `c1` with issues `[12]` is redirected to change `c2` after `c1` was merged
- **THEN** both `c1` and `c2` are linked to issue 12

### Requirement: Issue label of a linked change
For every link added or removed, the application SHALL bring the label `livespec:<change name>` of that issue in line with the state at that time. When a routing or an approved Shaping links the issue to the change, it SHALL create the label when missing and add it to the issue; otherwise it SHALL remove the label. It MUST NOT write a comment.

#### Scenario: Attach labels the issue
- **WHEN** a message is routed `attach` to change `per-ip-cap` with issues `[12]` and the effects run
- **THEN** issue 12 has the label `livespec:per-ip-cap` and no new comment

#### Scenario: Redirect removes the label
- **WHEN** that message is then redirected to `reply` and the effects run
- **THEN** issue 12 does not have the label

#### Scenario: Another link keeps the label
- **WHEN** two messages are attached to `per-ip-cap` with issues `[12]`, one of them is redirected to `reply`, and the effects run
- **THEN** issue 12 still has the label

#### Scenario: Approved Shaping keeps the label
- **WHEN** a message attached to `per-ip-cap` with issues `[12]` is redirected to `reply` after an approved Shaping covered issue 12 with that change, and the effects run
- **THEN** issue 12 still has the label

#### Scenario: Late effects end in the last state
- **WHEN** the forge is unavailable while a message is attached with issues `[12]` and redirected to `reply`, and both effects run after the forge is back
- **THEN** issue 12 does not have the label

### Requirement: Limits of the issue label
Bringing the label in line with a link MUST remove only a label the application added itself, and MUST NOT touch the issue when the change is closed or unknown. The clean-up after an abandon, which removes the change's label whoever added it, is specified by `ship-and-merge` and is not limited by this requirement. A failing forge call SHALL be retried and MUST NOT undo the routing. Removing the label of an issue the forge does not know SHALL count as done.

#### Scenario: Closed change is left alone
- **WHEN** a message attached to `per-ip-cap` with issues `[12]` is redirected to `reply` after the change was merged, and the effects run
- **THEN** issue 12 still has the label

#### Scenario: Label that was there before stays
- **WHEN** issue 12 already has the label `livespec:per-ip-cap`, a message is attached to that change with issues `[12]` and later redirected to `reply`, and the effects run
- **THEN** issue 12 still has the label

#### Scenario: Stop after the label was written
- **WHEN** the process stops after the label was added and before the effect was marked done, the effect runs again, and the message is then redirected to `reply`
- **THEN** issue 12 does not have the label

#### Scenario: Unavailable forge does not undo the attach
- **WHEN** the forge is unavailable and a message is routed `attach` with issues `[12]`
- **THEN** the message is attached, the link is stored and the label effect is due again

### Requirement: Issue label logs
A failure of the label effect SHALL carry the forge's code only, and its logs MUST carry ids, issue numbers and codes only, never an issue title or body.

#### Scenario: Failed label names the code
- **WHEN** the forge answers `unauthorized` to the label write
- **THEN** the effect's error names `unauthorized` and no log holds the issue's title
