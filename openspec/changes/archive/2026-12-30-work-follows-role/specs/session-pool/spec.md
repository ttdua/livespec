## ADDED Requirements

### Requirement: Role holder
Every session SHALL belong to a role of its subject: the main session of a change, the Shaping session of a Shaping, or for any other session the task it was opened for, or the role of the session it was opened to follow. The holder of a role SHALL be the session of that role stored last, in whatever state it is.

#### Scenario: Ended session holds until it is replaced
- **WHEN** main session `s-1` is `failed` and has no successor
- **THEN** it is still the holder

#### Scenario: Other tasks are other roles
- **WHEN** two scouts of one Shaping were opened for different tasks
- **THEN** each holds its own role

#### Scenario: Follower with another task
- **WHEN** an implementer session is opened for a new task to follow session `s-1`
- **THEN** it is the holder read by `s-1`

#### Scenario: Sessions stored at the same instant
- **WHEN** a session and its successor carry the same creation time
- **THEN** the successor is the holder

### Requirement: Role holder reads
The holder of a session's role SHALL be readable from the store alone, by session id, by change and by Shaping, also inside a caller's transaction. A listed or read session SHALL say whether it holds its role.

#### Scenario: Successor holds the role
- **WHEN** main session `s-1` of a change was replaced by `s-2`
- **THEN** the holder read by `s-1`, by `s-2` and by the change is `s-2`, and only `s-2` is listed as holding its role

### Requirement: Inputs follow the role
An unread Input of a session that no longer holds its role SHALL be moved to the holder, once and in queue order, together with its effort trigger when that has no outcome yet. This SHALL hold for Inputs unread at the replacement, for Inputs stored for the earlier session afterwards, and, at recovery, for Inputs a stop of the app left behind. A session that no longer holds its role MUST NOT be given a further Input.

#### Scenario: Late Input reaches the successor
- **WHEN** `s-1` was replaced by `s-2` and an `answer` is then enqueued for `s-1`
- **THEN** `s-2` receives it once and `s-1` holds no unread Input

#### Scenario: Input during the replacement
- **WHEN** an Input is stored for `s-1` after its successor was stored and before the replacement ends
- **THEN** the successor receives it once

#### Scenario: Replacement cut by a stop of the app
- **WHEN** the app stops after the successor of `s-1` was stored and before its unread Inputs were moved, and starts again
- **THEN** the successor receives each of them once

#### Scenario: Successor replaced before it took over
- **WHEN** the app stops while the successor `s-2` of `s-1` is `starting` and an Input of `s-1` was not moved yet, starts again, and `s-2` is replaced by `s-3`
- **THEN** `s-3` receives that Input once

#### Scenario: Open effort trigger moves
- **WHEN** an `instruction` with an undecided `chat` trigger is unread when its session is replaced
- **THEN** the trigger belongs to the successor and is decided with its next effort decision

### Requirement: Inputs that do not follow at once
When the holder was opened for another task, an Input whose key names the earlier task MUST stay behind. An Input stored for an ended holder SHALL stay unread until a successor takes it over.

#### Scenario: Old task stays behind
- **WHEN** an implementer with an unread task and an unread note is followed by a session with another task
- **THEN** the successor receives the note and not the earlier task

#### Scenario: Input waits for a successor
- **WHEN** a `signal` is enqueued for a `failed` main session, which is then replaced
- **THEN** the successor receives it once

### Requirement: No session for closed work
The pool SHALL ask through a port whether the work of a session is open: its change is started or its Shaping active, and the review dispatch or survey its task names, when one is stored, has not ended. Opening or replacing a session of closed work SHALL be refused with `work-closed`. When the answer cannot be read, the work SHALL count as open and a warning be logged.

#### Scenario: Replacing for a closed change
- **WHEN** the main session of a merged change is replaced
- **THEN** the answer is `work-closed` and no session is stored

#### Scenario: Unreadable answer
- **WHEN** the port rejects while a session is launched
- **THEN** the launch goes on and one warning names the session

### Requirement: Stored sessions of closed work
A session of closed work that waits for its launch SHALL become `closed` without an agent. At recovery, a stored session of closed work that has not ended, a `resting` one included, SHALL become `closed` without being resumed.

#### Scenario: Closed change at a restart
- **WHEN** a change was abandoned, the app stopped before its main session was closed, and it starts again
- **THEN** the session is `closed` and its agent was not resumed

#### Scenario: Approved Shaping at a restart
- **WHEN** a Shaping was approved, the app stopped before its sessions were closed, and it starts again
- **THEN** its Shaping session and its scouts are `closed` and no agent was resumed

#### Scenario: Subject closed while a launch waits
- **WHEN** a session waits for a slot, its change is abandoned, and a slot frees
- **THEN** the session is `closed` and no agent was created

### Requirement: Agent start limit
An agent that has not answered 120 seconds after the pool asked for its session to be created or resumed SHALL be ended, whatever agent it is: its process is stopped, the session becomes `failed`, `session.ended` with reason `failed` is published, its slot and token are released, its unread Inputs are kept, and a warning names the session, the agent and the limit.

#### Scenario: Silent launch
- **WHEN** an agent never answers its launch and 120 seconds pass
- **THEN** the session is `failed`, its slot is free, and one warning names the session, the agent and 120000 ms

#### Scenario: Silent resume
- **WHEN** a stored session is resumed after a restart, its agent never answers and 120 seconds pass
- **THEN** the session is `failed`, its unread Inputs are kept, and the recovery ends

#### Scenario: Silent Shaping agent
- **WHEN** the agent of a Shaping session never answers its launch and the limit passes
- **THEN** the session is replaced under the failure cap, the delay and the budget

### Requirement: Agents that finish starting
An agent that finishes starting before the limit MUST NOT be affected by it, and one that finishes later MUST NOT open a session. The limit SHALL be measured with the pool's timers.

#### Scenario: Start within the limit
- **WHEN** an agent answers its launch after 119 seconds
- **THEN** the session is `idle`, and nothing happens when the limit passes

#### Scenario: Answer after the limit
- **WHEN** an agent answers its launch after the limit has passed
- **THEN** no agent session is left open and the session stays `failed`

## MODIFIED Requirements

### Requirement: Opening a session
Opening a session SHALL take the project, the subject (a change or a Shaping), the role, the working directory, the work the decider rules take (the `Work` input of the `decider-rules` session rules: kind, phase, areas, difficulty, tags, files, fix round, persona, risk), an optional phase kind, an optional pack version and phase, the change's priority (for a change subject), an optional work brief (the object built by the `decider-rules` work brief), and for a subagent an optional session id chosen by the caller, an optional session it follows, unit id, attempt number, list of tried models and pinned effort with an optional pinned model, and SHALL return the session id at once in state `pending`. The pool SHALL number the main and Shaping sessions of a subject from 1, and no number SHALL be used twice. Opening a main or Shaping session for a subject that has one MUST return the holder of that role. Opening again with a stored session id MUST return that session. Orchestrator sessions MUST be refused with `invalid-role`. The pool SHALL store the work brief with the session, bounded as the `decider-rules` work brief bounds it, and a session opened without one SHALL have none. A pending session SHALL be launched when the slots allow it; stopping a pending session SHALL close it without creating an agent session.

#### Scenario: Open is idempotent per generation
- **WHEN** the main session of change `c1` is opened twice, concurrently
- **THEN** both calls return the same session id and one session of generation 1 is stored

#### Scenario: Orchestrator is refused
- **WHEN** a session with role `orchestrator` is opened
- **THEN** the result is an error with code `invalid-role`

#### Scenario: Brief is stored bounded
- **WHEN** a session is opened with a work brief whose summary is 6000 characters
- **THEN** the stored session holds the brief with its summary cut to the work brief bound and `truncated: true`

#### Scenario: Caller chooses the id
- **WHEN** a reviewer session is opened twice with id `s-77`
- **THEN** both calls return `s-77` and one session is stored

### Requirement: Interrupt and stop
Interrupting a main session SHALL cancel its running turn and close every running subagent session of the same change; its unread Inputs MUST stay queued or delivered until "Waiting after an interrupt" lets them through, and an interrupt MUST NOT count as a failed attempt. Interrupting a session with no running turn SHALL do nothing and succeed. Stopping a session SHALL close its agent session if one exists, revoke its token, release its slot and make it `closed`; stopping a closed or failed session SHALL do nothing. When the agent has not let the stop go on 10 seconds after it was asked for, its process SHALL be ended, and the stop SHALL finish the same way; an agent that answers within that time MUST NOT be killed for its answer being late. An interrupt alone MUST NOT end an agent. Stopping a session whose agent is still starting, or disposing the pool, SHALL end that agent and MUST NOT wait for its answer; the stopped session becomes `closed`, and a disposed pool leaves the stored state as it is. Inputs held by the adapter for a turn boundary when the turn is interrupted SHALL be sent with the next turn. Interrupting any session but a main session MUST NOT start a wait.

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

#### Scenario: Stop of a hung agent
- **WHEN** a session's agent never answers a steering request, the session is stopped and 10 seconds pass
- **THEN** the session is `closed`, `session.ended` with reason `closed` is published once, its process is gone and its slot is free

#### Scenario: Slow agent is not killed
- **WHEN** an agent answers a steering request 9 seconds after its session was asked to stop
- **THEN** the session is closed in the usual way, without its process being ended from outside

#### Scenario: Interrupt of a hung agent
- **WHEN** a session whose agent never answers is interrupted and 10 seconds pass
- **THEN** its agent process still runs and the session has not ended

### Requirement: Main sessions for changes
The pool SHALL implement the `MainSessions` port: every operation names the change, never a session. `open` opens the main session, or answers the one the change has, replacing it when it has ended; `current` answers the holder; `replace` stores the next generation, closes every other main session of the change that has not ended, moves their unread Inputs to the new one and enqueues a handoff `signal` with key `session:<new id>:handoff` naming the previous session; `replaceEnded` does the same only when the holder has ended, and otherwise answers the holder; `interrupt` interrupts the holder; and `close` stops every main session of the change that has not ended. A replacement SHALL be stored before the previous session is closed, replacements of one change SHALL run one after the other, and a `replace` asked for while another `replace` runs MUST answer the session of that one. With an agent that hangs, `replace` SHALL finish within the bound of "Interrupt and stop". Failures SHALL answer `unavailable`. The main session SHALL be opened with the work brief of its change (kind `change-main`: the change name, summary, references and notes). A replacement session, and the successor the pool opens for a failed session, SHALL keep the work brief of the session it follows.

#### Scenario: Replace moves unread Inputs
- **WHEN** main session `s-1` has a queued Input and is replaced
- **THEN** the new session holds the Input and a handoff `signal`, `s-1` is `closed` even if its turn was running, and `s-1`'s token resolves to nothing

#### Scenario: Main session carries the change brief
- **WHEN** change `add-login` with summary "Add login", one reference and one note is started
- **THEN** its main session is stored with a work brief holding the name `add-login`, the summary, the reference and the note

#### Scenario: Successor of a failed session keeps the brief
- **WHEN** a main session with a work brief fails and is replaced
- **THEN** the successor holds the same work brief

#### Scenario: Replacement keeps the brief
- **WHEN** main session `s-1` with a work brief is replaced by `s-2`
- **THEN** `s-2` holds the same work brief, and its launch request carries it

#### Scenario: Two replacements at once
- **WHEN** the main session of a change is replaced twice at the same time
- **THEN** both calls answer the same new session, and one session was stored

#### Scenario: App start meets New session
- **WHEN** the user replaced a failed main session by `s-2`, and `replaceEnded` is then called for the change
- **THEN** it answers `s-2` and no session is stored

#### Scenario: Replacing a hung main session
- **WHEN** the agent of main session `s-1` never answers a steering request, an Input is queued, and `s-1` is replaced
- **THEN** once 10 seconds have passed the new session holds the queued Input and `s-1` is `closed`

#### Scenario: Interrupt reaches the successor
- **WHEN** main session `s-1` was replaced by `s-2`, whose turn runs, and the change is interrupted
- **THEN** the turn of `s-2` ends `interrupted`

### Requirement: Resume after restart
When the daemon starts and its MCP origin is known, the pool SHALL resume every stored session that was `idle` or `running`: issue a new token, resume its agent session from the stored agent session id without a preamble, make it `idle`, watch it, requeue its delivered but unread Inputs, and, unless the session waits after an interrupt, deliver its queued Inputs with waking allowed, each Input reaching the agent once. A session whose resume fails SHALL become `failed` and keep its unread Inputs for a replacement. `pending` sessions SHALL wait for slots again. A session that no longer holds its role SHALL become `closed`, not be resumed. A main or Shaping session left `starting` by the previous run SHALL become `failed`, for the app start to replace. For any other session left `starting` the pool SHALL first store its successor and then fail it, so a listener of its `session.ended` already finds the successor; when the successor cannot be stored, the session SHALL still be failed. A session launched since this daemon start MUST NOT be failed, reopened or resumed, as *Scratch sweep at start* of `session-sandbox` says. Disposing the pool MUST stop agent processes without closing their sessions.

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

#### Scenario: Replaced session is not resumed
- **WHEN** the app stops after the successor of `s-1` was stored and before `s-1` was closed, and starts again
- **THEN** `s-1` is `closed`, its agent was not resumed, and the successor is launched

#### Scenario: Starting main session is failed
- **WHEN** a main session is `starting` when the pool is disposed, and a new pool recovers on the same store
- **THEN** the session is `failed`, its unread Inputs are kept, and the pool itself stored no successor

### Requirement: Continue after a cut turn
When recovery resumes a session of any role that was `running`, the pool SHALL enqueue one `signal` telling it that the app restarted and that it should continue its work, unless an Input that wakes it is already queued or the session waits after an interrupt. A further restart before the session read that `signal` MUST NOT add another.

#### Scenario: Cut turn continues
- **WHEN** the app stopped during an implementer's turn whose Inputs were all read, and a new pool recovers
- **THEN** the agent is resumed and starts a turn with one Input telling it to continue

#### Scenario: Idle session is left alone
- **WHEN** a recovered implementer session was `idle`
- **THEN** it receives no such Input

#### Scenario: Other roles continue
- **WHEN** the app stopped during a turn of a Shaping session and of a scout whose Inputs were all read, and a new pool recovers
- **THEN** each starts a turn with one Input telling it to continue

#### Scenario: Main session continues
- **WHEN** the app stopped during a main session's turn whose Inputs were all read, and a new pool recovers
- **THEN** the agent is resumed and starts a turn with one Input telling it to continue

#### Scenario: Interrupted main session is not woken
- **WHEN** a main session was interrupted, the app stopped before the turn had ended, and a new pool recovers
- **THEN** the session is `idle`, no such Input is stored, and no turn starts

#### Scenario: Two restarts without a turn
- **WHEN** the app stops during a turn, starts, stops before the resumed session took a turn, and starts again
- **THEN** the session holds one such Input

### Requirement: Shaping session source
The pool package SHALL provide Shaping sessions over the pool that read a Shaping only through a `ShapingSessionSource` port. For a Shaping the port SHALL answer the open request of its Shaping session, the text of its context, the highest sequence number of the sources that context holds, and the sources with their sequence numbers, texts and Input classes, or nothing when the Shaping cannot have a session; on nothing, ensuring MUST open no session and enqueue no Input.

#### Scenario: A source without an answer opens nothing
- **WHEN** the source answers nothing for Shaping `sh-1` and its session is ensured
- **THEN** no session is opened and no Input is enqueued

### Requirement: Ensuring a Shaping session
Ensuring the session of a Shaping SHALL run one at a time per Shaping and MUST open none while a Shaping session of it is `pending`, `starting`, `idle` or `running`. Otherwise it SHALL open the next session from the source's answer, numbered by the pool: generation 1 by opening, at once; a later one by replacing the latest Shaping session, when the failure cap, the replacement delay and the replacement budget allow it, which keeps the work brief and moves the unread Inputs; a replaced session that had failed stays `failed`. Opening a Shaping session that exists already MUST give that session. Ensuring MUST NOT wait for the agent to take an Input.

#### Scenario: Ensuring twice opens one session
- **WHEN** the session of Shaping `sh-1` is ensured twice, concurrently
- **THEN** one Shaping session of generation 1 exists, opened with the source's request

#### Scenario: A failed session is replaced
- **WHEN** Shaping `sh-1`'s generation 1 session finished a turn, has a queued Input, then fails, and its session is ensured after the replacement delay
- **THEN** a generation 2 Shaping session is opened with the same work brief and holds the queued Input, and generation 1 stays `failed`

### Requirement: Shaping session context
After ensuring, the live, pending or opened Shaping session SHALL hold the source's context as an `instruction` with key `shaping:<shaping id>:context:<session id>:<n>`, `n` being the highest sequence number of the sources it holds. It MUST NOT be enqueued when the session already holds a context Input of that Shaping in any state, its own or one moved from a predecessor, so each session gets the context once.

#### Scenario: The context is enqueued once
- **WHEN** the session of Shaping `sh-1` is ensured twice
- **THEN** its Shaping session holds one context `instruction`

#### Scenario: An unread context moves with the replacement
- **WHEN** a Shaping session fails before reading its context and its successor is opened
- **THEN** the successor holds the moved context and no second one

#### Scenario: A read context is not sent again
- **WHEN** the session of `sh-1` has read its context, a source is added, and the session is ensured
- **THEN** the session holds one context Input

### Requirement: Scope of the wait
The wait after an interrupt SHALL survive a restart of the app. A session that replaces the waiting one SHALL inherit it when the app start replaces an ended session, and MUST NOT when the user asked for the replacement. Interrupting a session with no running turn, or a failed interrupt, MUST NOT start a wait; whether a turn runs SHALL be read from the agent session, not from the stored state.

#### Scenario: Wait survives a restart
- **WHEN** an interrupted main session has a `queued` signal and an unread `delivered` instruction, and the pool is disposed and recovered on the same store
- **THEN** the session is resumed `idle` and receives nothing until a new `instruction` is enqueued

#### Scenario: Replacement does not wait
- **WHEN** an interrupted main session with a queued `signal` is replaced by the user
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

#### Scenario: Automatic replacement keeps waiting
- **WHEN** an interrupted main session with a queued `signal` cannot be resumed after a restart, and the app start replaces it
- **THEN** the new session holds the `signal`, its context, its phase entry and its handoff, and starts no turn

#### Scenario: Instruction ends an inherited wait
- **WHEN** a new `instruction` is then enqueued for the change's main session
- **THEN** the new session starts a turn
