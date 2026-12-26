## ADDED Requirements

### Requirement: Fresh context of a wake
When a wake submits to an idle conversation, the runtime SHALL first start a new context, so the model sees none of the earlier entries, which MUST stay in storage. The new context SHALL hold, in this order and before the input: the open questions, the recent conversation, the project status and the unseen notices. A part with nothing to show SHALL be left out.

#### Scenario: Second wake sees records, not the old transcript
- **WHEN** `msg-1` was handled by a run that called `get_status`, and the user posts `msg-2` while the conversation is idle
- **THEN** the first request for `msg-2` holds the text of `msg-1` once, inside the recent conversation, holds no tool call or tool result of the earlier run, and the transcript in storage still holds them

#### Scenario: Stop between the context and the input
- **WHEN** the process stops after the new context was stored and before the message was submitted, and the runtime starts
- **THEN** the message is submitted once and its first request holds the parts of the new context once

### Requirement: When no new context starts
While a run is active, the runtime MUST NOT start a new context; an input that arrives joins that run. A wake that submits nothing MUST NOT start one.

#### Scenario: Message during a run joins its context
- **WHEN** a run is working and the user posts a second top-level message
- **THEN** no new context is started and the next request holds the earlier tool rounds of that run and the message

#### Scenario: Wake without an input
- **WHEN** the project is woken and no message is pending
- **THEN** the transcript holds no new context

### Requirement: Size of a request
For a model with a context window of 32 000 tokens or more, every request of a run MUST stay at or below the model's blocking threshold (the window without the room kept for the answer) as pi-durable measures it, and at or below the window by the estimate of Limits of the context parts. This holds for a run in which no single model message exceeds 10 % of the window and no later text has more tokens per character than the texts the wake started with.

#### Scenario: Small model through a long history
- **WHEN** 1 000 top-level messages are posted one after another on a model with a 32 000 token window whose maximum output is as large as its window, and each run makes a tool round with 2 results of 50 000 characters
- **THEN** no run fails and every message has one routing record

#### Scenario: Backlog after the model was unavailable
- **WHEN** 20 messages of 20 000 characters waited for an available model with a 32 000 token window, and the model becomes available
- **THEN** every request is at or below the blocking threshold and every message has one routing record

#### Scenario: History that is not English
- **WHEN** a project on a model with a 32 000 token window and a maximum output of 4 000 tokens holds 1 000 messages of 2 000 Chinese characters, and a run makes 6 tool rounds with results of 50 000 Chinese characters
- **THEN** every request is at most 32 000 tokens by the estimate, and the run ends with an answer

### Requirement: Request size over a long history
The size of the first request of a wake MUST NOT grow with the number of stored messages once the limits of its parts are reached.

#### Scenario: One and one thousand messages
- **WHEN** a project on a model with a 32 000 token window holds 1 message, then 1 000 and then 2 000 messages of 2 000 characters, and is woken each time
- **THEN** every request of the three runs is at or below the blocking threshold, and the first requests with 1 000 and with 2 000 messages differ in size by less than 1 %

### Requirement: Limits of the context parts
In a new context the open questions SHALL take at most 5 % of the context window, the recent conversation 10 %, the project status 10 % and the unseen notices 5 %. Tokens SHALL be estimated as one per 3.5 ASCII characters and one per other character.

#### Scenario: Large window does not fill up
- **WHEN** the same project uses a model with a 1 000 000 token window and holds 1 000 messages of 200 characters
- **THEN** the recent conversation of a wake holds at most 20 turns

#### Scenario: Text that is not English
- **WHEN** the recent conversation is built from messages of 1 000 Chinese characters on a model with a 32 000 token window
- **THEN** it holds the newest 3 of them and no older one

### Requirement: Recent conversation
The recent conversation SHALL hold the newest chat messages of the project, thread messages included, oldest first, each with its id, author, thread, text and, for a user message, its current routing. A user message without a routing record or marked handed back MUST be left out, because it is an input.

#### Scenario: Thread message is marked
- **WHEN** the newest message is a routed reply in the thread of change `c1`
- **THEN** the recent conversation holds it with thread `change c1`

#### Scenario: Input is not repeated
- **WHEN** the user posts `msg-5` and the project is woken
- **THEN** the text of `msg-5` occurs once in the first request

### Requirement: Length of the recent conversation
The recent conversation SHALL hold at most 20 turns, a turn being a user message and the orchestrator messages after it, and SHALL be read from at most the 100 newest messages. A message that does not fit the size limit SHALL be left out whole with every older one, except that the newest message SHALL be shortened when it alone does not fit.

#### Scenario: Newest turns are kept
- **WHEN** a project holds 30 turns of short messages and is woken on a large model
- **THEN** the recent conversation holds the newest 20 turns in order and none of the older ones

#### Scenario: Older messages are left out whole
- **WHEN** the 3 newest messages fit the limit together and the fourth does not
- **THEN** the recent conversation holds exactly those 3 messages with their full text

#### Scenario: Newest message alone is too large
- **WHEN** the newest stored message is from the orchestrator, has 20 000 characters and the model has a 32 000 token window
- **THEN** the recent conversation holds only that message, shortened, with the number of characters left out

### Requirement: Status snapshot of a wake
The project status of a new context SHALL be read at the wake and list the open requests, the changes that are not closed and the open Shapings with their status and issue numbers, and the changes closed in the last 14 days with id, name and outcome (`merged` or `abandoned`). Building it MUST run a fixed number of store queries whatever the number of closed changes.

#### Scenario: Recently merged change
- **WHEN** change `c1` was merged 3 days ago and change `c2` 30 days ago, and the project is woken
- **THEN** the snapshot lists `c1` with its name and `merged`, and not `c2`

#### Scenario: Status is current at each wake
- **WHEN** change `c4` is running at the first wake and merged before the second
- **THEN** the first request of the second wake shows `c4` as merged and nowhere as running

### Requirement: Status snapshot over its limit
When the snapshot exceeds its limit, closed changes SHALL be left out first, the ones closed earliest first, then open items, the ones opened earliest first. The snapshot MUST then say how many open and how many closed items are missing, and name `get_status` for the open and `search_project` for the closed ones.

#### Scenario: Snapshot over its limit
- **WHEN** a project on a model with a 32 000 token window has 200 open changes and 50 changes closed yesterday
- **THEN** the snapshot lists no closed change, lists the open changes opened last, and names the number of missing open and closed items with `get_status` and `search_project`

### Requirement: Limits of what a run reads
The text of a user message given as input SHALL be shortened to 10 % of the context window. The result of a tool call SHALL be shortened to 10 % of the window, and all results of one tool round together to 15 %. A shortened text SHALL keep its start and its end and say how many characters were left out. Stored messages, forwarded texts and Shaping sources MUST NOT be shortened by these limits.

#### Scenario: Long message is forwarded in full
- **WHEN** a message of 20 000 characters is posted on a model with a 32 000 token window and the orchestrator routes it `attach` to a started change
- **THEN** the input of the run holds a shortened text with the number of characters left out, and the change's Input holds all 20 000 characters

#### Scenario: Parallel tool results
- **WHEN** the model calls 5 tools in one round that each return 50 000 characters, on a model with a 32 000 token window
- **THEN** the 5 results together take at most 15 % of the window in the next request and each says how much was left out

### Requirement: Compaction thresholds
The compaction thresholds SHALL follow the limits of the model a wake runs. The room kept for the answer SHALL be the model's maximum output plus 5 % of the context window, and up to 25 % more for text that is not ASCII, at most 40 % of the window together. Background compaction SHALL start at 50 % of the window. A model without a context window SHALL be treated as one of 32 000 tokens.

#### Scenario: Thresholds follow the model
- **WHEN** a project is woken with a model of window 32 000 and maximum output 4 000, and then with one of window 1 000 000 and maximum output 64 000
- **THEN** the answer room is 5 600 and then 114 000 tokens, the recent context 8 000 and then 250 000, and background compaction starts at 16 000 and then 500 000

#### Scenario: Model without a window
- **WHEN** a project is woken with a model whose context window is 0
- **THEN** the thresholds are those of a window of 32 000 tokens

### Requirement: When compaction thresholds are set
A wake SHALL set the compaction thresholds of the conversation when it starts a new context, when the model changed, or when the conversation has none. A wake that joins a run MUST otherwise keep them.

#### Scenario: Joining message keeps the thresholds
- **WHEN** a run works with the thresholds of an ASCII text and the user posts a message of 2 000 Chinese characters that joins it
- **THEN** the thresholds do not change

#### Scenario: Model changed during a run
- **WHEN** the project's model changes from a window of 32 000 to one of 1 000 000 tokens while a run works, and the user posts a message
- **THEN** the recent context is 250 000 tokens at once

#### Scenario: Conversation without thresholds
- **WHEN** a run of a conversation without thresholds works on a model of window 32 000 and maximum output 4 000, and the user posts a message
- **THEN** the answer room is 5 600 tokens

### Requirement: Recent context kept by a compaction
A compaction SHALL keep 25 % of the context window as recent context, or less when the blocking threshold is below 70 % of the window, so that the kept part is at least 45 % of the window below that threshold. The kept part SHALL be smaller in proportion when the text of the wake has more tokens per character than ASCII text.

#### Scenario: Maximum output as large as the window
- **WHEN** a project is woken with a model of window 131 072 and maximum output 131 072
- **THEN** the answer room is 40 % of the window, 15 % is kept as recent context, and the run is answered

### Requirement: Compaction from records
The summary of a compaction SHALL be built from records and MUST NOT hold project status. A compaction MUST NOT make a model call. When the records cannot be read, the summary SHALL say so and tell the model to call `get_status`, and the run SHALL go on.

#### Scenario: No model call
- **WHEN** a run on a model with a 32 000 token window compacts twice
- **THEN** every request the model received is a request of the run and none asks for a summary

#### Scenario: Status is not summarised
- **WHEN** a run called `get_status` while change `c4` was running and then compacts
- **THEN** the summary does not name the status of `c4`

#### Scenario: Records cannot be read
- **WHEN** the chat store fails while a compaction builds its summary
- **THEN** no summary is asked from the model, the summary names `get_status`, and the run ends with an answer

### Requirement: Parts of a compaction summary
A summary SHALL take at most 20 % of the context window and hold, in this order: the messages of the run that are not routed yet and leave the model's view (at most 10 %), the unseen notices (5 %), the open questions (5 %), and the recent conversation in what is left. Every such message SHALL keep its id and a part of its text; the texts SHALL be shortened evenly when they do not fit.

#### Scenario: Unrouted message survives
- **WHEN** the message a run is handling leaves the model's view through a compaction before it was routed
- **THEN** the summary holds its id and text, and the model can still route it

#### Scenario: Many unrouted messages
- **WHEN** 6 unrouted messages of 20 000 characters leave the model's view through one compaction on a model with a 32 000 token window
- **THEN** the summary holds the id and the start of each and is at most 20 % of the window

### Requirement: Asking a clarification question
`ask_clarification` SHALL take `messageId`, `question` (1 to 500 characters), `choices` (2 to 4) and optional `issues` as `route_message` does. A choice SHALL be one of: `attach` with a change reference, `shape` with a reference to an open Shaping, `shape` with a title of 1 to 120 characters, or `reply`. It SHALL post the question as an orchestrator message without a thread, store its choices, and route the message `reply` with reason `asked the user where it goes`.

#### Scenario: Question is asked
- **WHEN** `ask_clarification` is called for unrouted `msg-1` with question `Where should this go?` and choices `attach` to `c1`, `shape` titled `Login limits` and `reply`
- **THEN** one orchestrator message with that text holds the three choices, `msg-1` has one routing record `reply`, and nothing is sent to `c1` and no Shaping is opened

#### Scenario: Handed-back message
- **WHEN** `msg-4`, attached to `c1`, is handed back and `ask_clarification` is called for it
- **THEN** its record gains a `reply` redirect, it is not marked handed back any more, and the question is open

### Requirement: Refused and repeated questions
A refused `ask_clarification` MUST store nothing. Two choices with the same target, or an issue that is no issue chip of the message, MUST be refused with `invalid-routing`; a target that cannot be used MUST be refused with the code routing to it would give.

#### Scenario: Closed change as a choice
- **WHEN** `ask_clarification` names a merged change in a choice
- **THEN** the result is `failed` with `change-closed`, no message is posted and the message stays unrouted

#### Scenario: Same choice twice
- **WHEN** two choices are `attach` to the same change
- **THEN** the result is `failed` with `invalid-routing` and nothing is stored

### Requirement: Messages that can be asked about
A message that is routed, not handed back and has no open question MUST be refused with `already-routed`, and so MUST a message the user asked to have answered. Asking again about a message whose question is open SHALL return that question and store nothing; when the question was stored without its `reply` routing, the call SHALL add only that routing. Routing a message and asking about it at the same time SHALL be handled one after the other.

#### Scenario: Replay after a crash
- **WHEN** the question was stored, the process stopped before the `reply` record, and the call runs again
- **THEN** there is one question message and `msg-1` has one routing record

#### Scenario: User already chose an answer
- **WHEN** the user picked `reply` for the question about `msg-1` and `ask_clarification` is called for `msg-1` again before it is answered
- **THEN** the result is `failed` with `already-routed` and no second question is posted

#### Scenario: Routed elsewhere in the same round
- **WHEN** the model calls `ask_clarification` and `route_message` with `attach` to `c1` for `msg-1` in one tool round and the `attach` is recorded first
- **THEN** `msg-1` has one routing record `attach`, the call of `ask_clarification` is `failed` with `already-routed`, and no question is posted

#### Scenario: Stop while asking about a handed-back message
- **WHEN** a question about handed-back `msg-4` was stored, the process stops before its `reply` routing, and the user redirects `msg-4` to `reply`
- **THEN** the question is not open and the conversation receives `msg-4` once to answer

### Requirement: Open question
A question SHALL be open from the `reply` routing that asking stored until the next routing of its message is stored. It MUST NOT be open while its message is marked handed back. It MUST NOT expire and SHALL survive a restart.

#### Scenario: Settled question leaves the context
- **WHEN** the user picked a choice of the question and later posts another message
- **THEN** the new context does not list the question as open

### Requirement: Open questions in the context
While open, a question SHALL be part of every new context and compaction summary with its id, its text, its choices and its message. When more than 10 questions are open or they exceed their limit, the newest SHALL be shown with the number of the others. The newest SHALL always be shown, with the text of its message shortened when needed.

#### Scenario: Question after a restart
- **WHEN** a question about `msg-1` is open, the process restarts and the user posts `msg-9`
- **THEN** the first request for `msg-9` holds the question, its choices and `msg-1`

#### Scenario: More than ten questions
- **WHEN** 12 questions are open and the project is woken on a large model
- **THEN** the context lists the 10 newest and says that 2 more are open

#### Scenario: Question about a long message
- **WHEN** the only open question is about a message of 20 000 characters on a model with a 32 000 token window
- **THEN** the context holds the question, all its choices and the shortened message within 5 % of the window

### Requirement: Picking a choice
The service SHALL let the user pick one choice of a question, in span `orchestrator.answer-question`. The pick SHALL redirect the question's message to the target of the choice as User redirect effects defines, or for `reply` as User redirect to an answer defines, without a decision of the model. Every pick SHALL store a redirect, also `reply`. A redirect of the message that is not a pick SHALL settle the question too.

#### Scenario: Pick attaches the original message
- **WHEN** the user picks `attach` to started change `c1` with main session `s1` for the question about `msg-1`
- **THEN** `s1` has one Input with exactly the text of `msg-1`, `msg-1` has one routing record `reply` with one redirect `attach` to `c1`, and the model was not called

#### Scenario: Pick just answer
- **WHEN** the user picks `reply` for the question about `msg-1`
- **THEN** `msg-1` has one redirect `reply`, the conversation receives it once to answer, and the question is settled

#### Scenario: Redirect menu settles the question
- **WHEN** the user redirects `msg-1` to a new Shaping while its question is open and then picks `attach`
- **THEN** the pick is refused with `question-closed` and `msg-1` has one redirect

### Requirement: Refused and repeated picks
An unknown question MUST be refused with `question-not-found` and an unknown choice with `invalid-routing`. When the redirect is refused, its code SHALL be returned and the question SHALL stay open; `store-failed` is not a refusal, and Pick interrupted by a stop applies to it. Picks and redirects of one message SHALL be handled one after the other.

#### Scenario: Two different picks at once
- **WHEN** two different choices of one question are picked at the same time
- **THEN** one succeeds, the other is refused with `question-closed`, and `msg-1` has one redirect

#### Scenario: Refused pick keeps the question open
- **WHEN** the user picks a change that was merged after the question was asked
- **THEN** the result is `change-closed`, the routing is unchanged, and another choice can still be picked

### Requirement: Picks on a settled question
Picking the same choice again SHALL return the stored record and change nothing, also after the message was routed elsewhere since. Another pick on a settled question, or a pick on a question that never opened, MUST be refused with `question-closed`.

#### Scenario: Pick on a question that never opened
- **WHEN** a question about `msg-1` was stored, its `reply` routing was not, and a choice of it is picked
- **THEN** the result is `question-closed` and `msg-1` is not routed

#### Scenario: Same pick twice at once
- **WHEN** the same choice is picked twice at the same time
- **THEN** both results are the same record and `msg-1` has one redirect

#### Scenario: Late repeat of a pick
- **WHEN** the user picks `attach` to `c1`, redirects `msg-1` to a new Shaping, and the first pick is sent again
- **THEN** the stored record is returned, `msg-1` stays routed `shape`, and `c1` gets no second Input

### Requirement: Pick interrupted by a stop
A pick or typed answer that was accepted and not completed, because the process stopped or a store failed, SHALL be completed before anything else routes the message, and at the latest at the next start. When it is refused then, the question SHALL be open again.

#### Scenario: Pick after a stop
- **WHEN** the process stops after a pick of started change `c1` enqueued its Input and before the redirect was stored, and the runtime starts
- **THEN** `c1` holds one Input for the message, its routing is `attach` to `c1`, and the question is settled with that choice

#### Scenario: Other choice after a change closed
- **WHEN** a pick of started change `c1` enqueued its Input, the process stopped before the redirect was stored, `c1` was closed, the runtime starts, and the user picks started change `c2`
- **THEN** the main session of `c2` holds one Input with the message text and the current routing is `attach` to `c2`

#### Scenario: Other title after a refused completion
- **WHEN** a pick of a new Shaping `A` opened it, the process stopped before the redirect was stored, completing the pick at the start is refused, and the user redirects the message to a new Shaping `B`
- **THEN** a Shaping `B` with the message as source exists and the current routing is `shape`

## MODIFIED Requirements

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
- **THEN** the chat message, chat reference, conversation, own-request, issue label and clarification tables exist and the migration is recorded under the `orchestrator` module

### Requirement: Only livespec tools
The harness SHALL install only the livespec orchestrator extension, and every conversation SHALL be offered exactly the tools `route_message`, `post_chat_message`, `run_user_command`, `request_scope_decision`, `ask_clarification`, `get_status`, `read_item`, `search_project` and `read_forge`, so the orchestrator has no code, shell, edit or file tool. Its system prompt SHALL be the orchestrator role prompt and the `livespec-routing` skill text from `@livespec/prompts`.

#### Scenario: Only livespec tools
- **WHEN** a project's conversation agent is resolved
- **THEN** its tool names are exactly the nine livespec tools, and none is `bash`, `read`, `write` or `edit`

#### Scenario: Prompt from role prompts
- **WHEN** the system prompt of a project's conversation is rendered
- **THEN** it contains the orchestrator role prompt and the text of the `livespec-routing` skill

### Requirement: Waking on user messages
A top-level user message SHALL be submitted to the project's conversation as user input holding the message id, its text and its references, with request id `chat:<projectId>:<messageId>:<n>` (`n` its routing attempt number), so a repeated submission adds nothing. A busy conversation SHALL take it at its next tool round; an idle one SHALL start a run in a new context, as Fresh context of a wake defines. A top-level message stored but not submitted when the process stopped, and a message marked handed back but not submitted at its current attempt number, SHALL be submitted when the runtime starts. The pending messages MUST be selected in the store (submitted attempt below the current attempt), read at start in pages of at most 100 messages, so the number of store queries does not grow with the number of messages already submitted.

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
The service SHALL relay to the project's conversation, as input that wakes it, every `request.opened`, `change.merged` and `change.abandoned` event of the project, with request id `relay:<event id>`, and every change report passed to `relay(projectId, { reportId, changeId, kind, summary })` with `kind` `ready`, `blocked` or `failed`, with request id `relay:<projectId>:<reportId>`. A repeated relay MUST add nothing. A relay to an idle conversation SHALL start its run in a new context; one that waits behind a run SHALL start the next run in the same context. Relay texts SHALL carry ids, kinds and references only. While the model is unavailable, a relay SHALL be written as a notice instead and never wakes the conversation later. A `request.opened` for a request that `request_scope_decision` opened MUST NOT be relayed; the service SHALL remember the ids of the requests it opened. A report's `summary` is not copied into the relay text.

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

#### Scenario: Relay starts a new context
- **WHEN** a `change.merged` event of `c1` is published while the conversation is idle after an earlier run
- **THEN** the first request holds the project status with `c1` as merged, the relay, and no tool result of the earlier run

### Requirement: Notices
The service SHALL write every `change.started`, `change.phase-entered`, `change.paused`, `change.resumed`, `shaping.opened`, `shaping.approved` and `project.settings-changed` event of the project into its conversation as a notice entry, which MUST NOT start a run and is seen by the model at its next run. A notice that no answered request has held, in full or in a summary, is unseen; a new context SHALL carry every unseen notice, oldest first, and when they exceed their limit the oldest that fit with the number of the others, which stay unseen. A notice for a project without a conversation SHALL create it.

#### Scenario: Notice creates the conversation
- **WHEN** a `change.started` event is published for a project that has no conversation
- **THEN** the project has one conversation holding that notice and no run started

#### Scenario: Notice does not wake
- **WHEN** a `change.phase-entered` event is published while the conversation is idle
- **THEN** the transcript holds a notice entry for it and no run starts

#### Scenario: Notice is carried into the new context
- **WHEN** a `change.started` event is published while the conversation is idle and the user then posts a message
- **THEN** the first request holds the notice once, and the first request of the wake after that does not hold it

#### Scenario: Notice survives a failed run
- **WHEN** a new context carried a notice, the model errors on its first request, and the user posts another message
- **THEN** the first request for that message holds the notice

#### Scenario: Notices over their limit
- **WHEN** 300 unseen notices exist on a model with a 32 000 token window and two wakes are answered
- **THEN** the first context holds the oldest notices and says how many are left out, and the second starts with the first one that was left out

#### Scenario: Notice left out of a summary
- **WHEN** notices that no request has held leave the model's view through a compaction, some do not fit its summary, and the run ends with an answer
- **THEN** the next context holds the ones that did not fit and not the others

### Requirement: Routing tool
`route_message` SHALL take `messageId`, `decision` (`reply`, `command`, `attach` or `shape`), `reason` (1 to 500 characters), `evidence` (1 to 10 quotes of 1 to 500 characters), `target` (a reference text; required for `attach`, optional for `shape`), `title` (1 to 120 characters; required for `shape` without a target), `issues` (optional, 0 to 20 distinct issue numbers, see Named issues of a message) `tags` (optional, distinct capability tags, used by `shape` only) and `answeredBy` (optional, the id of a user message that answers the open question of `messageId`, see Routing once). It MUST refuse with `message-not-found` a message that is not a user message of the project and with `invalid-routing` a quote that does not occur in the message text, or with `answeredBy` in the text of that message. `reply` and `command` SHALL only record the routing.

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
A call of `route_message` for a message marked handed back SHALL be handled as in Hand-back, even when the decision and target equal its current routing. For any other message that already has a routing record, it SHALL answer `ok` with the stored record when the requested decision and target equal its current routing and `issues` is left out or holds the same numbers, so a replayed call succeeds, and MUST otherwise be refused with `already-routed`, except for a handed-back message (see Hand-back) and a message whose question is open. While its question is open, a call without `answeredBy` MUST be refused with `already-routed`, whatever its decision, and a call with `answeredBy` and decision `command` with `invalid-routing`. When `answeredBy` names a user message of the project posted after the question, the call SHALL append a redirect to the routing record, also for `reply`, and settle the question; an empty `issues` keeps its meaning that no issue is to be handled; an `answeredBy` that is not such a message MUST be refused with `invalid-routing`.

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

#### Scenario: Typed answer routes the original message
- **WHEN** the question about `msg-1` is open, the user posts `msg-3` `the first one`, and `route_message` is called for `msg-1` with `attach` to `c1`, `answeredBy` `msg-3` and evidence `["the first one"]`, and then for `msg-3` with `reply`
- **THEN** `c1` receives the text of `msg-1`, `msg-1` has one record `reply` with one redirect `attach`, the question is settled, and `msg-3` has one record `reply`

#### Scenario: Orchestrator cannot answer its own question
- **WHEN** the question about `msg-1` is open and `route_message` is called for it with `attach` and no `answeredBy`, and then with `answeredBy` a user message posted before the question
- **THEN** the results are `already-routed` and `invalid-routing`, and the question is still open

### Requirement: User redirect
The service SHALL let the user redirect a routed user message to `reply`, to `attach` on a change, or to `shape` on an open Shaping or a new Shaping titled with 1 to 120 characters, and store the new routing as a redirect. It MUST refuse a message that is not a user message of the project with `message-not-found` and one without a routing record with `routing-not-found`. A redirect while the question about the message is open SHALL settle it and always store a redirect, also to `reply`. It SHALL run in span `orchestrator.redirect-message`.

#### Scenario: Message without routing is refused
- **WHEN** a user message without a routing record is redirected
- **THEN** the result is `routing-not-found`

#### Scenario: Orchestrator message is refused
- **WHEN** an orchestrator message is redirected
- **THEN** the result is `message-not-found`

#### Scenario: Redirect while a pick is applied
- **WHEN** a pick of `attach` to `c1` is being applied and the user redirects the same message to a new Shaping
- **THEN** `msg-1` has the redirect `attach` to `c1` followed by the redirect `shape`, and the question is settled with the pick

### Requirement: User redirect to the same target
A redirect of a message that is not marked handed back and has no open question SHALL change nothing when its target equals the current routing (same decision for `reply`, same change for `attach`, a current `shape` holding the message or any current `shape` for a titled one), except an unmarked current `reply`, which completes the answer as User redirect to an answer defines. A handed-back message's redirect is always applied, except a `reply` while its current routing is `reply`, which changes nothing.

#### Scenario: Same change changes nothing
- **WHEN** `msg-6`, routed `attach` to `c1`, is redirected to `attach` on `c1`
- **THEN** the stored record is returned, no Input is enqueued and no redirect is stored

#### Scenario: Handed-back message back to its change
- **WHEN** `msg-11`, routed `attach` to started change `c1` and handed back, is redirected to `attach` on `c1`
- **THEN** a redirect is stored, `c1`'s main session gets a new Input with the next attempt key, and the mark is cleared

#### Scenario: Replayed redirect to a new Shaping
- **WHEN** the redirect of `msg-8` to a new Shaping titled `Per-user limits` is sent twice
- **THEN** one Shaping `Per-user limits` exists and the record holds one redirect

### Requirement: User redirect to an answer
A redirect to `reply` SHALL store the `reply` redirect, mark the message handed back at its new attempt with reason `The user asked for an answer, not a routing.`, and submit it to the conversation, for top-level and thread messages. A `reply` redirect of a message whose current routing is an unmarked `reply` and whose question is not open SHALL complete the mark and submission; after the orchestrator has answered, such a late replay asks it once more. Only the call that sets the mark SHALL submit the message. A call that finds the message marked at its attempt or a later one MUST submit nothing and SHALL return the stored record. Restart and later routing follow Hand-back and Waking on user messages.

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

#### Scenario: Answer while a question is open
- **WHEN** the question about `msg-1` is open and the user redirects `msg-1` to `reply`
- **THEN** `msg-1` has one record `reply` with one redirect `reply`, the conversation receives it once, and the question is settled

### Requirement: Forwarding a message to a change
Forwarding a user message to a change SHALL, for a started change, ensure its main session and enqueue an `instruction` Input to it whose text is the stored message text unchanged, with key `chat:<projectId>:<messageId>:<n>:<changeId>` (`n` its routing attempt number), so a replay to the same change adds nothing and a forward to another change is never taken for a replay; for a change not started it SHALL append the text unchanged to the change's context and store the routing record (or, for a handed-back message, the redirect) in the same transaction, so a replay cannot append it twice; Attach routing and Thread replies then record nothing more. A closed change MUST be refused with `change-closed`, and a refusal to ensure the main session SHALL be returned with its code. When the routing log answers `store-failed` while the message's routing attempt is read, the forward MUST be refused with `store-failed` and enqueue, append and record nothing; a store failure MUST NOT be taken as a message without a routing record.

#### Scenario: Same message id in two projects
- **WHEN** `msg-1` of `p1` is forwarded to started change `c1` and `msg-1` of `p2` to started change `c2`
- **THEN** each change's main session holds one Input with its own message text

#### Scenario: Forwarded text is unchanged
- **WHEN** `msg-4` with text `@[per-ip-cap](ref:change/c1@5) also cap /login at 10/min` is forwarded to change `c1`, started with main session `s1`
- **THEN** `s1` has one `instruction` Input with exactly that text and key `chat:p1:msg-4:1:c1`

#### Scenario: Replay of a context append
- **WHEN** `msg-5` is routed `attach` to not-started change `c2` and the tool call runs again after a crash
- **THEN** `c2`'s context holds the text once and `msg-5` has one routing record

#### Scenario: Routing store fails while forwarding
- **WHEN** the routing log answers `store-failed` while `msg-6` is routed `attach` to started change `c1`
- **THEN** the result is `failed` with `store-failed`, `c1`'s main session has no Input for `msg-6` and no routing is recorded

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
- **THEN** `s2` has one Input with the message text and key `chat:p1:msg-4:2:c2`, and the current routing is `attach` to `c2`

#### Scenario: Handed-back message reaches the conversation again
- **WHEN** top-level `msg-9`, submitted with request id `chat:p1:msg-9:1` and routed `attach`, is handed back
- **THEN** the conversation receives it again with request id `chat:p1:msg-9:2`

### Requirement: User redirect effects
`attach` SHALL forward the message as Forwarding a message to a change defines; `shape` SHALL add it as Shape routing defines, a new Shaping with key `redirect:<projectId>:<messageId>:<n>:<title hash>` (`n` the routing attempt number, the hash the first 16 hexadecimal characters of the SHA-256 of the title), without tags, so a replay finds its Shaping and another title opens another one. For a redirect to `shape`, an empty list of named issues SHALL count as no list, so the issues of the message become `issue` sources that a brief can cover. A refusal SHALL be returned with its code and store nothing. A redirect clears a hand-back mark and does not withdraw an earlier Input.

#### Scenario: Redirect a reply to a started change
- **WHEN** `msg-3`, routed `reply`, is redirected by the user to started change `c1` with main session `s1`
- **THEN** `s1` has one `instruction` Input with the message text and key `chat:p1:msg-3:2:c1`, and the current routing of `msg-3` is `attach` to `c1`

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

### Requirement: Tools never wait
Every orchestrator tool SHALL return its result in the same call: no tool sleeps, parks on a signal or waits for a task, a session or the user.

#### Scenario: Run ends after the tools return
- **WHEN** the scripted model calls each of the nine tools once and answers
- **THEN** the run ends and the conversation is idle with no sleeping or waiting task

### Requirement: Chat list read
The service SHALL list a project's chat messages newest first, by page, from an optional cursor and a limit of 1 to 100 (default 50), and only the messages of one change's or Shaping's thread when a thread is given. Each entry SHALL hold the message with its references and widgets and, for a user message, its routing record with redirects and current routing (`undefined` when not routed) and whether its question is open. The entry of a question SHALL hold the id of the message it asks about, its choices, whether it is open and, when it was settled by a target among its choices, which one. The result SHALL carry the next page's cursor, absent on the last page. A cursor that does not decode MUST be refused with `invalid-cursor`, a limit out of range with `invalid-page`.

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

#### Scenario: Question in the list
- **WHEN** a question about `msg-1` with 3 choices is listed, and listed again after the second choice was picked
- **THEN** the question is first open and `msg-1` waits for a choice, and then it is settled with the second choice and `msg-1` waits for none
