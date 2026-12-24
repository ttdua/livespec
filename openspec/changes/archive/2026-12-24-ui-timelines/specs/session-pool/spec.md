## ADDED Requirements

### Requirement: Tool call detail
The pool SHALL store with a `completed` or `failed` tool call row its diffs and its output, when the update has them. A call SHALL keep at most 20 diffs, each side of a diff at most 8 KiB with its beginning kept, and at most 8 KiB of output with its end kept; everything cut SHALL be marked as cut, with the number of diffs left out. A diff path inside the session's working directory SHALL be stored relative to it. Rows stored before this requirement SHALL read back without a detail.

#### Scenario: Edited file is stored with its diff
- **WHEN** a session with working directory `/w` completes tool call `Edit a.ts` with a diff of `/w/src/a.ts` from `one` to `two`
- **THEN** its activity row holds one diff of `src/a.ts` with old text `one` and new text `two`, not marked as cut

#### Scenario: Long output keeps its end
- **WHEN** a tool call completes with 20,000 bytes of output
- **THEN** the row holds the last 8,192 bytes and is marked as cut

#### Scenario: Many diffs are bounded
- **WHEN** a tool call completes with 25 diffs, the first with a new text of 9,000 bytes
- **THEN** the row holds the first 20 diffs, says that 5 were left out, and the first diff holds the first 8,192 bytes marked as cut

#### Scenario: Older rows have no detail
- **WHEN** a store with activity rows from before the detail column is migrated and read
- **THEN** each row reads back with its text and no detail

### Requirement: Secrets are removed from activity
Before an activity row is stored, every known secret of the session SHALL be replaced by `[redacted]` in its text, diffs and output, before anything is cut; a message row built from several updates SHALL be checked as a whole. The known secrets SHALL be the session's resolved MCP environment values and header values (a `Bearer` value also without its prefix), its session token and the app's known secrets. A value shorter than 8 characters SHALL NOT be replaced.

#### Scenario: Secret in a command's output
- **WHEN** a session was launched with a stdio server whose variable `TOKEN` resolves to `s3cret-value`, and a tool call named `echo s3cret-value` completes with output `s3cret-value` and a diff adding `key=s3cret-value`
- **THEN** no stored activity row contains `s3cret-value`, and its name, output and diff show `[redacted]`

#### Scenario: Secret known after the launch
- **WHEN** a forge token becomes known to the app after the session was launched, and a tool call then outputs it
- **THEN** the stored output shows `[redacted]`

#### Scenario: Secret in a message and a permission title
- **WHEN** the agent of that session sends the message updates `the key is s3cret` and `-value`, and asks permission for `echo s3cret-value`
- **THEN** its message row reads `the key is [redacted]` and its permission row holds no `s3cret-value`

#### Scenario: Short values are left alone
- **WHEN** a variable of a session's MCP server resolves to `true` and a tool call completes with output `true`
- **THEN** the stored output is `true`

### Requirement: Waiting after an interrupt
After an interrupt of a main session whose turn runs, the session SHALL wait: no Input SHALL be delivered to it and nothing SHALL wake it until an `instruction` or `answer` is stored for it after the interrupt and the interrupted turn has ended. That Input SHALL end the wait, and the queued Inputs SHALL then be delivered in their order. A `signal` or `notice` MUST NOT end the wait.

#### Scenario: Queued signal does not restart the session
- **WHEN** a `signal` is queued for a running main session, the session is interrupted, and a second `signal` is enqueued
- **THEN** the session is `idle` and the agent receives neither

#### Scenario: Milestone queued before the interrupt waits
- **WHEN** an `answer` with a `gate` trigger is held for the end of a running main session's turn, and the session is interrupted
- **THEN** the session is `idle`, the `answer` stays `queued` and no effort request is made

#### Scenario: Instruction during the ending turn
- **WHEN** a main session is interrupted and an `instruction` is enqueued before the interrupted turn has ended
- **THEN** the turn ends `interrupted` and the agent then receives the `instruction` once, in a new turn

#### Scenario: New instruction ends the wait
- **WHEN** a `signal` was queued before the interrupt and an `instruction` is enqueued after it
- **THEN** the agent receives the `signal`, then the `instruction`

### Requirement: Scope of the wait
The wait after an interrupt SHALL survive a restart of the app. A session that replaces the waiting one MUST NOT inherit it. Interrupting a session with no running turn, or a failed interrupt, MUST NOT start a wait; whether a turn runs SHALL be read from the agent session, not from the stored state.

#### Scenario: Wait survives a restart
- **WHEN** an interrupted main session has a `queued` signal and an unread `delivered` instruction, and the pool is disposed and recovered on the same store
- **THEN** the session is resumed `idle` and receives nothing until a new `instruction` is enqueued

#### Scenario: Replacement does not wait
- **WHEN** an interrupted main session with a queued `signal` is replaced
- **THEN** the new session receives the `signal` and its handoff

#### Scenario: Interrupt of an idle session starts no wait
- **WHEN** an idle main session is interrupted and a `signal` is then enqueued
- **THEN** the agent receives the `signal`

#### Scenario: Earlier wait is kept
- **WHEN** a main session waits after an interrupt and is interrupted again while idle, and a `signal` is then enqueued
- **THEN** the agent receives nothing

#### Scenario: Turn ended just before the interrupt
- **WHEN** the agent session is already `idle` while the stored state still reads `running`, and the session is interrupted
- **THEN** the interrupt succeeds, no wait starts and a queued `signal` is delivered

### Requirement: Interrupt does not wait for the agent
An interrupt SHALL send the cancel without waiting for any request the agent has not answered. The interrupted turn SHALL end when its prompt returns, whatever stop reason the agent gives, and MUST NOT continue with Inputs held for the turn's end. When a steering request is answered after the interrupt, an Input the agent took (`injected`, `startedNewTurn`) MUST NOT be sent again, and one it did not take MUST NOT start a turn. Held Inputs and Inputs not taken SHALL be sent with the next turn.

#### Scenario: Unanswered steering request
- **WHEN** a steering request of a running main session is unanswered and the session is interrupted
- **THEN** the agent receives the cancel before it answers the steering request

#### Scenario: Second Input of a wake hangs
- **WHEN** an idle session is woken with two Inputs, the agent runs with the first, never answers the steering of the second, and the session is interrupted
- **THEN** its stored state read `running` before the interrupt, and the agent receives the cancel

#### Scenario: Agent finishes as the cancel arrives
- **WHEN** an agent without steering holds an Input, the session is interrupted, and the running prompt returns `end_turn`
- **THEN** the turn ends `interrupted`, no further prompt is sent, and the held Input is sent with the next turn

#### Scenario: Late steering answer
- **WHEN** a session is interrupted and the agent then answers the pending steering request with `promptRequired`
- **THEN** no turn starts and that Input is sent with the next turn

#### Scenario: Late injected answer
- **WHEN** a session is interrupted, the agent then answers the pending steering request with `injected`, and a new `instruction` starts the next turn
- **THEN** the next prompt holds only the new `instruction`

### Requirement: Subagents stop in the background
An interrupt SHALL answer once the cancel is sent, without waiting for the subagents it stops. A subagent that cannot be stopped MUST NOT keep another one running, and its failure SHALL be logged.

#### Scenario: Hung subagent does not hold the interrupt
- **WHEN** a main session and two subagents of its change run, the first subagent never answers a steering request, and the main session is interrupted
- **THEN** the interrupt answers, the main turn ends `interrupted` and the second subagent is `closed`

### Requirement: Inputs stored through the queue are delivered
When `input.queued` is published for a pool session, the pool SHALL schedule its delivery as for an Input enqueued through the pool. A failure MUST NOT fail the producer's enqueue.

#### Scenario: Queue-only instruction wakes an idle session
- **WHEN** an `instruction` is enqueued for an idle session through the Input queue, not through the pool
- **THEN** the session starts a turn with it

#### Scenario: Queue-only instruction reaches a running session
- **WHEN** an `instruction` is enqueued through the Input queue for a session whose turn runs
- **THEN** the agent receives it once, during that turn

#### Scenario: Milestone still waits for its decision
- **WHEN** a phase milestone is enqueued through the pool for an idle main session on an unflagged model
- **THEN** its effort is decided once before the agent receives it, and it is delivered once

#### Scenario: Input of an unknown session
- **WHEN** an Input is enqueued through the queue for a session id the pool does not know
- **THEN** the enqueue succeeds and the pool delivers nothing

### Requirement: Shaping session ensure result
Ensuring the session of a Shaping SHALL report whether it opened a session, found a pending or live one, or opened none.

#### Scenario: Ensure reports what it did
- **WHEN** an active Shaping without a session is ensured twice, and a declined Shaping is ensured
- **THEN** the results are opened, already live, and not opened

### Requirement: Session read
The pool SHALL return one session by id with its project, subject, role, state, model, effort, task id, phase kind, creation and end times, end reason, activity version and whether it waits after an interrupt, or nothing for an unknown id, reading only the store. The session list SHALL carry the same fields.

#### Scenario: One session is read
- **WHEN** a scout session of change `c1` is read by its id, and an unknown id is read
- **THEN** the first returns role `scout`, subject change `c1` and its task id, the second nothing, and the agent session adapter receives no call

## MODIFIED Requirements

### Requirement: Agent session updates over ACP
The adapter SHALL map agent message chunks to `message`, tool calls and their updates to `tool-call` with status `started`, `completed` or `failed`, a `completed` or `failed` one with the call's text content as its output and a `completed` one also with its diffs (for each of the two, the last update of the call that carried any), the prompt's stop reason to `turn-ended` with reason `completed` (`end_turn`; `max_tokens` and `max_turn_requests` also add a `warning` update naming the stop reason), `interrupted` (`cancelled`, or any stop reason once the turn was interrupted) or `failed` (`refusal` or an error), and the end of the agent process to `exited`. Usage SHALL be read from the prompt response's `usage` or, for the `pi` profile, from `_meta.piAcp.usage`, and missing fields SHALL count as 0.

#### Scenario: pi usage is read from its metadata
- **WHEN** a `pi` turn ends with `_meta.piAcp.usage` `{ inputTokens: 150, outputTokens: 30, cachedReadTokens: 120, cachedWriteTokens: 5 }`
- **THEN** its `turn-ended` usage is input 150, output 30, cache read 120, cache write 5

#### Scenario: Agent process dies
- **WHEN** the fake agent process exits during a turn
- **THEN** subscribers receive `turn-ended` with reason `failed`, then `exited`

#### Scenario: Diff and output are mapped
- **WHEN** the fake agent sends a tool call, an update with a diff of `/w/a.ts` and text `wrote 3 lines`, and a `completed` update without content
- **THEN** subscribers receive `started` without diffs, then `completed` with that diff and output

#### Scenario: Failed call reports no diff
- **WHEN** the fake agent sends a tool call with a diff and then a `failed` update with text `no match`
- **THEN** subscribers receive `failed` with output `no match` and no diff

### Requirement: Input delivery through the pool
Enqueueing an Input for a pool session SHALL store it through the Input queue and then schedule delivery to that session with waking allowed, unless the session waits after an interrupt; the pool SHALL watch every live session so reads are recorded. The pool SHALL accept an optional effort trigger with an Input, its kind (one of the effort trigger kinds of `decider-system-one`: `phase`, `gate`, `answer`, `chat`, `instruction`, `ci-failed` or `review-comment`) and an id unique within the session, and record it with the Input; the application code that produces such an Input passes it. Triggers recorded before this change as milestones SHALL keep their kind, id and outcome. The composition root SHALL bind the `InputSink` port of `@livespec/changes` and the `RequestInputs` port of `@livespec/requests` so that an Input with a trigger is enqueued through `SessionPool.enqueue` with that trigger, and an Input without one is stored through the Input queue as before; the phase entry (`phase`), gate decision (`gate`) and Stuck or scope-decision answer (`answer`) milestones thus reach the main or Shaping session through the pool. A refusal of the pool SHALL be returned to the port as its failure.

#### Scenario: Input reaches a running session at its next step
- **WHEN** a turn of a pool session on the `pi` profile runs on the fake ACP agent with steering, and a `signal` is enqueued for it
- **THEN** the fake receives the signal's text through `_session/steering` before the turn ends, and the Input is `delivered`, then `read` when the turn completes

#### Scenario: Trigger is recorded with the Input
- **WHEN** an `instruction` Input is enqueued with trigger kind `chat` and id `chat:m-1`
- **THEN** the pool stores the trigger `chat` `chat:m-1` for that Input with no outcome

#### Scenario: Phase entry reaches the pool as a milestone
- **WHEN** the composed changes service moves a started change from `plan` to `build` on an unflagged model whose main session is idle
- **THEN** the pool stores the trigger `phase` `change:<id>:phase:build:1` with the phase entry Input, and one effort request is made for it before the Input is delivered

#### Scenario: Repeated phase entry asks once
- **WHEN** the same phase entry Input with its `phase` trigger is enqueued twice through the composed `InputSink`
- **THEN** one Input and one trigger are stored, and one effort request is made

#### Scenario: Input without a trigger keeps the queue path
- **WHEN** the composed `InputSink` enqueues the context Input, which has no trigger
- **THEN** the Input is stored in the Input queue, `SessionPool.enqueue` is not called, and no trigger is stored

#### Scenario: Pool refusal is the port's failure
- **WHEN** the composed `RequestInputs` enqueues a milestone Input for a session the pool does not know
- **THEN** the port answers `session-not-found` and the requests service logs it without refusing the answer

#### Scenario: Gate answer reaches the pool as a milestone
- **WHEN** the user approves a Define gate asked by a main session through the composed requests service, and the effects run
- **THEN** the pool stores the trigger `gate` with the `answer` Input

#### Scenario: Stuck answer reaches the pool as a milestone
- **WHEN** the user answers a Stuck request raised for a change whose main session is a pool session, and the effects run
- **THEN** the pool stores the trigger `answer` with the `answer` Input

### Requirement: Secrets stay out of logs
The pool and the adapter MUST NOT write a resolved MCP environment value, header value or session token to any log entry, span attribute or activity row; they SHALL name servers only. In text an agent sends, they are removed as "Secrets are removed from activity" defines, which leaves values shorter than 8 characters alone.

#### Scenario: Secret variable is not logged
- **WHEN** a session is launched with a stdio server whose variable `TOKEN` resolves to `s3cret-variable` and an HTTP server whose header resolves to `h3ader-value`, and a tool call outputs both and the session token, under a recording logger at level `debug` and a recording tracer
- **THEN** no log entry, span attribute or activity row contains `s3cret-variable`, `h3ader-value` or the session token

### Requirement: Session lifecycle states and events
A pool session SHALL be in one of the states `pending`, `starting`, `idle`, `running`, `resting`, `closed` or `failed`. Creating its agent session SHALL publish `session.created` with the role, model and effort. Closing it SHALL publish `session.ended` with reason `closed`, an agent process that ends while the session is not closing SHALL make it `failed` and publish `session.ended` with reason `exited`, and a failed creation SHALL make it `failed` and publish `session.ended` with reason `failed`. Storing a session and every stored state change SHALL publish `session.state-changed` with the new state and the session's change or Shaping; the end of a wait after an interrupt and a changed effort SHALL publish it with the unchanged state. The live states are `starting`, `idle` and `running`; leaving a live state MUST revoke the session token and release any slot.

#### Scenario: Created and failed sessions publish events
- **WHEN** one session is created and another's launch fails because the agent cannot start
- **THEN** `session.created` with role, model and effort is published for the first, and `session.ended` with reason `failed` for the second

#### Scenario: Agent exits
- **WHEN** a running session's agent process exits on its own
- **THEN** the session is `failed`, `session.ended` with reason `exited` is published, and its token resolves to nothing

#### Scenario: Turn start and end publish the state
- **WHEN** a main session of change `c1` is opened, launched, takes an Input and finishes its turn
- **THEN** `session.state-changed` events with `changeId` `c1` and states `pending`, `starting`, `idle`, `running` and `idle` are published in that order

### Requirement: Interrupt and stop
Interrupting a main session SHALL cancel its running turn and close every running subagent session of the same change; its unread Inputs MUST stay queued or delivered until "Waiting after an interrupt" lets them through, and an interrupt MUST NOT count as a failed attempt. Interrupting a session with no running turn SHALL do nothing and succeed. Stopping a session SHALL close its agent session if one exists, revoke its token, release its slot and make it `closed`; stopping a closed or failed session SHALL do nothing. Stopping a session whose agent is still starting, or disposing the pool, SHALL end that agent and MUST NOT wait for its answer; the stopped session becomes `closed`, and a disposed pool leaves the stored state as it is. Inputs held by the adapter for a turn boundary when the turn is interrupted SHALL be sent with the next turn. Interrupting any session but a main session MUST NOT start a wait.

#### Scenario: Interrupt stops subagents
- **WHEN** a change's main session and an implementer session of the same change are running and the main session is interrupted
- **THEN** the main turn ends `interrupted`, the implementer session is `closed`, and the main session is `idle`

#### Scenario: Token is refused after close
- **WHEN** a session is stopped and its former bearer token is sent to `POST /mcp`
- **THEN** the endpoint answers 401

#### Scenario: Held Input survives an interrupt
- **WHEN** an Input is held by an agent without steering and the turn is interrupted, and an `instruction` then wakes the session
- **THEN** the next prompt carries the held Input's text before the new one

#### Scenario: Stopping a pending session
- **WHEN** a session waiting for a slot is stopped
- **THEN** it is `closed` and no agent session is created for it

#### Scenario: Stopped session refuses Inputs
- **WHEN** a session is stopped and an Input is then enqueued for it
- **THEN** the Input stays `queued` and the agent receives nothing

#### Scenario: Stop while the agent is starting
- **WHEN** a session is stopped while its agent has not answered `session/new`
- **THEN** the stop finishes without that answer, the agent process is gone, the session is `closed`, and `session.ended` is published once

#### Scenario: Dispose while the agent is starting
- **WHEN** the pool is disposed while an agent has not answered
- **THEN** the disposal finishes without that answer and the stored session keeps its state

### Requirement: Resume after restart
When the daemon starts and its MCP origin is known, the pool SHALL resume every stored session that was `idle` or `running`: issue a new token, resume its agent session from the stored agent session id without a preamble, make it `idle`, watch it, requeue its delivered but unread Inputs, and, unless the session waits after an interrupt, deliver its queued Inputs with waking allowed, each Input reaching the agent once. A session whose resume fails SHALL become `failed` and keep its unread Inputs for a replacement. `pending` sessions SHALL wait for slots again, and for a session left `starting` by the previous run the pool SHALL first store its successor and then fail it, so a listener of its `session.ended` already finds the successor; when the successor cannot be stored, the session SHALL still be failed. A session launched since this daemon start MUST NOT be failed, reopened or resumed, as *Scratch sweep at start* of `session-sandbox` says. Disposing the pool MUST stop agent processes without closing their sessions.

#### Scenario: Pending session keeps its pack after a restart
- **WHEN** a session opened with pack version `v1` phase `build` is still `pending` when the pool is disposed, and a new pool recovers and launches it
- **THEN** its skills are prepared with pack version `v1` and phase `build`

#### Scenario: Restart delivers unread Inputs once
- **WHEN** a session has one Input `delivered` but not read and one `queued`, the pool is disposed, and a new pool recovers on the same store with a fresh fake ACP agent
- **THEN** the fake receives `session/resume` for the stored agent session id, then both Inputs exactly once, in order; the token issued at resume resolves to the session's binding and the token of the previous run resolves to nothing

#### Scenario: Failed resume keeps Inputs
- **WHEN** the agent answers the resume with an error
- **THEN** the session is `failed`, `session.ended` with reason `failed` is published, and its unread Inputs are still unread

#### Scenario: Successor stored before the starting session fails
- **WHEN** a scout session is `starting` when the pool is disposed, and a new pool recovers on the same store with a `session.ended` listener that lists the sessions of the scout's task
- **THEN** the listener sees the failed session and a `pending` successor with the same task id

#### Scenario: Starting session fails without a successor
- **WHEN** a session is `starting` when the pool is disposed, and a new pool whose session repository refuses inserts recovers on the same store
- **THEN** the session is `failed` and `session.ended` with reason `failed` is published

### Requirement: Session list reads
The pool SHALL list the sessions of a change or of a Shaping in one call, each with the fields of "Session read", reading only the store. It SHALL page a session's activity rows (messages, tool calls, warnings, permission answers and effort changes, each with a sequence number, kind, text and time) after a given sequence number up to a limit, or the newest rows, optionally before a given sequence number, up to a limit, both in ascending order. A tool call row SHALL carry a summary of its detail (each diff's path with its added and removed line counts, the output size and what was cut), and the full detail of one row SHALL be read by its sequence number. Consecutive message updates of one turn SHALL be one row. Each activity change SHALL raise the session's activity version and publish `session.activity` with the version, at most once per 250 ms per session with the latest version last.

#### Scenario: List does not touch the agent
- **WHEN** the sessions of a change with three sessions are listed
- **THEN** one call returns the three sessions with their states and the agent session adapter receives no call

#### Scenario: Activity pages by sequence
- **WHEN** a session has activity rows 1 to 5 and rows after 2 are read with limit 2
- **THEN** rows 3 and 4 are returned

#### Scenario: Activity events are coalesced
- **WHEN** ten message updates of one session arrive within 100 ms
- **THEN** at most two `session.activity` events are published and the last carries the latest version

#### Scenario: Newest rows first page
- **WHEN** a session has activity rows 1 to 5, and the newest rows are read with limit 2, and then before row 4 with limit 2
- **THEN** rows 4 and 5, then rows 2 and 3 are returned

#### Scenario: Detail is read by row
- **WHEN** row 3 is an edit of `a.ts` that added 2 lines and removed 1, and the newest rows and then the detail of row 3 are read
- **THEN** the page's row 3 names `a.ts` with 2 added and 1 removed lines and holds no file text, and the detail holds the diff

### Requirement: Effort changes at milestones
For a main or Shaping session whose model is not flagged `effort-change-breaks-cache`:
- A milestone Input (trigger kind `phase`, `gate` or `answer`) SHALL be held until no turn of the session runs and the session does not wait after an interrupt. The pool SHALL then ask the decider list for an effort once for the milestone together with every undecided non-milestone trigger of the session, send the new effort to the agent session only when it differs from the current one, store it, and only then deliver the milestone Input. When a batch decision of the session is running, the milestone decision SHALL wait for it first.
- An Input with any other trigger kind SHALL be delivered as any Input, without waiting. A step is one stretch of agent work between two step boundaries; a step boundary is a tool call of the session that completes or fails, or the end of a turn. A trigger whose Input reaches an idle session is decided at the first step boundary of the turn that Input starts. At the next step boundary of the session, the pool SHALL ask the decider list once for all undecided non-milestone triggers of the session, in enqueue order (the trigger order of `decider-system-one`), without delaying the delivery of other Inputs, and send and store the new effort when it differs; on an unflagged model this effort MAY be sent while the turn runs, between steps, without interrupting it. At most one such decision SHALL run per session; triggers that arrive while it runs SHALL wait for the next boundary. A trigger id already decided in the session SHALL be settled with that decision, without a new request.

Every Input without a trigger, every subagent session and every flagged model MUST NOT cause an effort request or change; the triggers of such a session SHALL be settled as kept. When the decision fails, the current effort SHALL be kept and the Input delivered. Each trigger SHALL be stored with its outcome and with the id of its decision record when one was made. Non-milestone triggers still undecided after a restart SHALL be decided at the first step boundary after the resume; an undecided milestone keeps its hold and is decided as above. The fix-loop round-5 level is not a pool trigger; it is set by "Fix round effort", also on a subagent session and a flagged model. After a sent effort change, a turn whose cache read is 0 following a turn whose cache read was above 0 SHALL be reported to the model pools as a cache loss.

#### Scenario: Milestone waits for the turn boundary
- **WHEN** a main session's turn runs on an unflagged model with effort `medium`, a phase milestone is enqueued, the decider answers `high`, and the turn ends
- **THEN** the agent receives the effort `high` after the turn ends and before the milestone's prompt

#### Scenario: Flagged model is never changed
- **WHEN** a gate milestone is enqueued for a main session whose model is flagged `effort-change-breaks-cache`
- **THEN** no effort request is made, no effort is sent, and the milestone is delivered at once

#### Scenario: Chat message never asks
- **WHEN** a user `instruction` without a trigger is enqueued for a main session on an unflagged model
- **THEN** no effort request is made

#### Scenario: Chat trigger is delivered at once and decided at the step boundary
- **WHEN** a main session's turn runs on an unflagged model with effort `medium`, an `instruction` with trigger `chat` is enqueued, a tool call then completes, and the decider answers `high`
- **THEN** the Input is steered into the turn before the decision, one effort request is made after the tool call completes, and the agent receives the effort `high` without the turn being interrupted

#### Scenario: Triggers of one step make one request
- **WHEN** a `chat`, a `review-comment` and a `ci-failed` trigger are enqueued during one step of a running main session, and the step ends
- **THEN** one effort request is made, carrying the three triggers

#### Scenario: Triggers during a running decision wait for the next boundary
- **WHEN** a batch decision is running and a `ci-failed` trigger is enqueued, and the batch decision then ends
- **THEN** no second request runs until the next step boundary, where one request carries only the `ci-failed` trigger

#### Scenario: Milestone absorbs pending triggers
- **WHEN** a `chat` trigger is undecided and a phase milestone is enqueued, and the turn ends
- **THEN** one effort request carries the `phase` and `chat` triggers, and both are stored with that decision's record id

#### Scenario: Idle session decides at the first boundary of its turn
- **WHEN** an `instruction` with trigger `chat` is enqueued for an idle main session on an unflagged model, and the turn it starts completes its first tool call
- **THEN** the Input starts the turn at once, and one effort request is made after that tool call

#### Scenario: Failed batch keeps the effort
- **WHEN** every decider entry times out for a batch of a `chat` trigger
- **THEN** the Input was already delivered, no effort is sent, the trigger is stored as kept, and no later boundary asks for it again

#### Scenario: Subagent triggers are settled as kept
- **WHEN** an Input with trigger `ci-failed` is enqueued for a subagent session and a step boundary follows
- **THEN** no effort request is made and the trigger is stored as kept

#### Scenario: Repeated trigger id makes no request
- **WHEN** two Inputs carry the trigger `review-comment` `rc-1` in two steps of one main session
- **THEN** one effort request is made, and the second trigger is stored with the first decision's record id

#### Scenario: Undecided trigger after a restart
- **WHEN** a main session restarts with an undecided `chat` trigger and its first step boundary after the resume follows
- **THEN** one effort request carries that trigger

#### Scenario: Same effort sends nothing
- **WHEN** the decider answers the current effort for a milestone or for a batch
- **THEN** no effort is sent to the agent session

#### Scenario: Cache loss is measured
- **WHEN** an effort change is sent and the next turn reports cache read 0 after a turn with cache read 500
- **THEN** the model pools record a cache loss for the session's model

### Requirement: Turns and steering
The adapter SHALL keep at most one prompt in flight per session. An Input delivered to an idle session SHALL start a turn with `session/prompt`. An Input delivered while a turn runs SHALL be `steered`: when the profile allows steering and the agent advertises `_meta.steering.supported`, it SHALL be sent with `_session/steering` and taken at the agent's next step; otherwise it SHALL be held and sent, with every other held Input, as the next `session/prompt` as soon as the running prompt returns, within the same turn. A turn SHALL emit one `turn-started` and one `turn-ended`, whose usage is summed over its prompts.

Every `_session/steering` request MUST carry `_meta.steering.idleBehavior: "promptRequired"`, next to the trace values. The adapter SHALL read the steering answer as follows; each of these answers SHALL keep steering on for the session:
- `{"outcome": "injected"}`: the agent owns the Input; the result is `steered`.
- `{"outcome": "promptRequired"}`, with any `reason`: the agent took nothing. While the adapter's prompt still runs, the Input SHALL be held for the next `session/prompt` of the same turn; when the session is idle, the Input SHALL start a turn.
- `{"outcome": "startedNewTurn"}`: the agent started a turn with the Input itself. The result SHALL be `steered`, the Input SHALL count as delivered, and the adapter MUST NOT send it again in a `session/prompt`. While the adapter's prompt still runs, that turn SHALL end when the prompt returns. When the session is already idle, the adapter SHALL emit a `warning` update and emit no `turn-started` for that turn.

Any other answer, or an error answer, SHALL turn steering off for the rest of the session, hold Inputs to the turn boundary, and log a warning that steering is unavailable.

After an interrupt, "Interrupt does not wait for the agent" SHALL take precedence for held Inputs and for `promptRequired`, unknown and error answers.

#### Scenario: Steering agent takes the Input at its next step
- **WHEN** a session on the `pi` profile runs on the fake agent, which advertises steering, under a recording propagator that returns `sentry-trace` `T`, a turn is running, and a second Input is delivered
- **THEN** the result is `steered`, the fake receives `_session/steering` with the Input's text before the running prompt returns, with `_meta` holding `sentry-trace` `T` at its top level and `steering.idleBehavior` `promptRequired`, the fake answers `injected`, and one `turn-ended` follows

#### Scenario: Steering stays on after an injected answer
- **WHEN** a session on the `pi` profile runs on the fake agent with steering, a turn is running, and two more Inputs are delivered one after the other
- **THEN** both results are `steered`, the fake receives two `_session/steering` requests and no further `session/prompt`, and no steering-unavailable warning is logged

#### Scenario: Idle answer starts a turn with the Input
- **WHEN** a steering request for a session on the `pi` profile is in flight, the running prompt returns, and the fake answers `promptRequired` with reason `noRunningTurn`
- **THEN** the result is `started`, the fake receives a new `session/prompt` with the Input's text, and a new turn emits its `turn-started`

#### Scenario: Idle answer during a running prompt holds the Input
- **WHEN** a turn of a `pi` session is running, a second Input is delivered, and the agent answers the steering request with `promptRequired` while the adapter's prompt still runs
- **THEN** the result is `steered`, the Input's text is sent in the next `session/prompt` of the same turn when the running prompt returns, one `turn-ended` follows, and a later Input during a turn is sent with `_session/steering` again

#### Scenario: Agent-started turn is not prompted again
- **WHEN** a session on the `pi` profile runs on the fake agent, which answers steering with `startedNewTurn`, a turn is running, and a second Input is delivered
- **THEN** the result is `steered`, the fake receives the Input's text only in `_session/steering` and never in a `session/prompt`, and one `turn-ended` follows

#### Scenario: Agent-started turn on an idle session is delivered once
- **WHEN** a steering request for a `pi` session is in flight, the running prompt returns, and the agent answers `startedNewTurn`
- **THEN** the result is `steered`, subscribers receive a `warning` update and no further `turn-started`, no `session/prompt` carries the Input's text, and a later Input during a turn is sent with `_session/steering` again

#### Scenario: Unknown steering answer holds Inputs
- **WHEN** the fake answers steering with `{"outcome": "steered"}` during a turn of a `pi` session, and two Inputs are delivered
- **THEN** the fake receives one `_session/steering`, both Inputs are sent in the next `session/prompt` when the running prompt returns, and a warning that steering is unavailable is logged

#### Scenario: Steering error answer holds Inputs
- **WHEN** the agent answers a steering request with JSON-RPC error `-32602` during a turn of a `pi` session, and two Inputs are delivered
- **THEN** both Inputs are sent in the next `session/prompt` when the running prompt returns, and a warning that steering is unavailable is logged with code `-32602`

#### Scenario: Agent without steering gets the Input at the turn boundary
- **WHEN** the fake does not advertise steering, a turn is running, and two Inputs are delivered
- **THEN** both results are `steered`, the fake receives one further `session/prompt` with both texts right after the first prompt returns, and subscribers receive one `turn-started` and one `turn-ended` with the usage of both prompts

#### Scenario: Recorded pi-acp exchange decodes
- **WHEN** the recorded pi-acp steering exchange is decoded: the `initialize` answer, an `injected` answer and a `promptRequired` answer with reason `noRunningTurn`
- **THEN** the agent advertises steering and the answers decode to `steered` and prompt-required without a protocol error

#### Scenario: Recorded exchange matches pi-acp
- **WHEN** the recorded steering requests are sent to `crates/pi-acp` driven by its fake pi, one during a turn and one while idle
- **THEN** pi-acp answers exactly the recorded `injected` and `promptRequired` answers
