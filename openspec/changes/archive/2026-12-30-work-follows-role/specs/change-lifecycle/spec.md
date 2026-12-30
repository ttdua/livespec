## ADDED Requirements

### Requirement: Main session at app start
At each app start, after the session pool's recovery has ended, the service SHALL continue the main session of every started change once: a change without one gets it opened, one whose main session has ended gets it replaced, and one with a live or waiting main session keeps it. In each case the briefing of "Main session" SHALL be completed.

#### Scenario: Failed resume is replaced
- **WHEN** the main session of a started change cannot be resumed after a restart
- **THEN** one successor is opened, it holds the unread Inputs, the context and the current phase entry, and the timeline has one `session-replaced` row by the application

#### Scenario: Session that died before the stop
- **WHEN** a main session is `failed`, the app stops and starts again
- **THEN** one successor is opened

#### Scenario: Session left starting
- **WHEN** the app stops while the main session is `starting`, and starts again
- **THEN** one successor is opened, and the next phase entry reaches it once

#### Scenario: Resumed session is kept
- **WHEN** the main session is resumed after a restart
- **THEN** no session is opened, no row is added and no Input is enqueued by this step

#### Scenario: Start cut before its session
- **WHEN** the app stops right after a Start committed, and starts again
- **THEN** the main session is opened with one context Input and one first phase entry

### Requirement: Limits of the app start step
An ended main session SHALL be replaced at most once per start; when the replacement ends too, the change waits for the user. A replacement SHALL be recorded as a `session-replaced` row with actor `application`, except that of a session whose opening was never recorded: that opening is then recorded as `session-opened`. A failure for one change MUST be logged and MUST NOT stop the others.

#### Scenario: Successor ends too
- **WHEN** the successor opened at a start fails while the app runs
- **THEN** no further session is opened until the user or the next start does

#### Scenario: Stop before the opening was recorded
- **WHEN** the app stops after the first main session was stored and before the change recorded it, the session is `failed` at the next start
- **THEN** one successor is opened and briefed, and the change records its main session as opened

#### Scenario: One change fails
- **WHEN** the session port refuses for one of two started changes at the start
- **THEN** the other change is continued, and one log line names the refused change

## MODIFIED Requirements

### Requirement: Main session
The change SHALL store that its main session was opened, never which session it is; the `MainSessions` port, asked with the change, answers the current one. After a Start commits, the service SHALL open the change's main session through that port, record that it was opened, enqueue the context package as an `instruction` Input with key `change:<change id>:context` through the `InputSink` port, its text ending with an `Incoming findings` section listing each finding the `IncomingFindings` port returns for the change (omitted when there is none), and then enqueue the phase entry of the change's current phase position (through the `PhaseEntries` port, without a return) with the key of "Phase entry Input". At Start the current position is the first phase at iteration 1, and its entry SHALL carry no effort trigger: the effort at Start was just decided. When `ensureMainSession` runs after the change moved on, the entry of the current position SHALL carry the `phase` trigger. The context, the phase entry and the incoming findings the session does not hold are its briefing; an Input the current session holds in whatever state, or an earlier main session of the change holds unread, under its key or that key followed by a session id, MUST NOT be sent again. A session that replaces another SHALL be briefed the same way: when the context or phase entry Input of that key was given to an earlier session, the successor SHALL receive its own as a `signal` whose key ends with its session id. Opening and enqueueing MUST be idempotent per change, so `ensureMainSession` can retry a Start whose session, context or phase entry step failed; the first opening SHALL record a `session-opened` row. `ensureMainSession` MUST be refused with `not-started` or `change-closed` in those states, SHALL succeed and enqueue nothing new when the session, the context Input and the phase entry Input of the current position exist, and SHALL return `session-unavailable` when a port fails. Until the main session was opened the change SHALL show reason `main-session-missing`. Replacing the main session SHALL be refused with `no-main-session` when none was opened, and otherwise SHALL call `MainSessions.replace` (which writes the handoff and moves unread Inputs), brief the new session, record a `session-replaced` timeline row and publish `change.session-replaced`.

#### Scenario: Start opens the session and delivers the package
- **WHEN** a change is started and the main sessions fake opens session `s-1`
- **THEN** the change records its main session as opened, and the Inputs enqueued for `s-1` are, in order, the `instruction` with key `change:<id>:context` and the first phase entry with key `change:<id>:phase:<first phase id>:1`, neither with an effort trigger

#### Scenario: A failed session open is retried
- **WHEN** the main sessions fake answers `unavailable` on Start and then succeeds on `ensureMainSession`
- **THEN** after Start the change is started with reason `main-session-missing`, and after `ensureMainSession` its session is opened and exactly one context Input and one first phase entry Input exist

#### Scenario: A failed first phase entry is retried
- **WHEN** the phase entries fake answers `unavailable` on Start and then succeeds on `ensureMainSession`
- **THEN** after Start its session has one context Input, and after `ensureMainSession` exactly one context Input and one first phase entry Input exist

#### Scenario: Retry after the change moved delivers the current phase
- **WHEN** a change whose main session was not opened moves from `define` to `plan`, and `ensureMainSession` then opens session `s-1`
- **THEN** `s-1` receives the context Input and the phase entry with key `change:<id>:phase:plan:1` and trigger `phase`, and no entry for `define`

#### Scenario: New main session
- **WHEN** the main session of a started change is replaced and the fake returns `s-2`
- **THEN** `s-2` is the change's main session and holds the context and the current phase entry, the timeline has a `session-replaced` row and `change.session-replaced` with `s-2` is published

#### Scenario: Incoming findings are delivered at Start
- **WHEN** a change created by a finding decision, with one incoming finding `f1` reported by the incoming findings fake, is started
- **THEN** its context Input ends with an `Incoming findings` section naming `f1`, and a change with no incoming finding has no such section

#### Scenario: Successor is briefed once
- **WHEN** `s-1` has read the context and the entry of `define` 1, is replaced by `s-2`, and `ensureMainSession` then runs twice
- **THEN** `s-2` holds one context Input and one phase entry of `define` 1, each a `signal`, and nothing is added to `s-1`

#### Scenario: Successor of a successor
- **WHEN** `s-2` holds its own context `signal` unread and is replaced by `s-3`
- **THEN** `s-3` holds that one context Input and no second one

#### Scenario: Unread briefing is not repeated
- **WHEN** `s-1` is replaced before it read its context and phase entry
- **THEN** `s-2` holds each of them once

### Requirement: Interrupt
Interrupting a change SHALL be refused with `not-started` or `change-closed` in those states. Interrupting a started, open change with a main session SHALL call `MainSessions.interrupt` with the change, record an `interrupted` row and publish `change.interrupted`. An interrupt MUST NOT count as a failed attempt or change the phase or iteration. A change without a main session MUST be refused with `no-main-session`.

#### Scenario: Interrupt keeps the phase
- **WHEN** a started change in phase `build` iteration 1 is interrupted
- **THEN** the main sessions fake received one interrupt for the change and the change is still in `build` iteration 1

### Requirement: Abandon
Abandoning a change that is not started or is started and open SHALL close it as `abandoned` with the time, record an `abandoned` row and publish `change.abandoned`; after commit its main session, whichever session that is by then, SHALL be closed through `MainSessions.close`. In the same transaction, the change's draft delta SHALL be discarded, releasing its spec locks, and the work that follows an abandon SHALL be stored, through the `ChangeClosing` port. Abandoning a closed change MUST be refused with `change-closed`, and abandoning a change while its merge is being completed with `merge-in-progress`. The abandoned change's name MUST stay taken, and a change that depends on it SHALL stay blocked with reason `dependency-abandoned`.

#### Scenario: Abandoned name stays taken
- **WHEN** change `add-login` is abandoned and a change is created with base `add-login`
- **THEN** the new change is named `add-login-2`

#### Scenario: Dependent of an abandoned change
- **WHEN** change B depends on change A and A is abandoned
- **THEN** B's status is `blocked` with reason `dependency-abandoned` naming A

#### Scenario: Abandon releases spec locks
- **WHEN** change A holds the lock of a requirement and is abandoned, and change B then writes that requirement
- **THEN** B's write succeeds and A's delta is empty

#### Scenario: Abandon during a merge
- **WHEN** the user abandons a change whose pull request was merged and whose main clone cannot be fast-forwarded
- **THEN** the result is `merge-in-progress` and the change stays open

#### Scenario: Abandon closes the successor
- **WHEN** the main session of a change was replaced at an app start and the change is abandoned
- **THEN** the successor is `closed`

### Requirement: Merge recorded
Recording a merge SHALL take the change and the merge commit sha, and SHALL be refused with `not-in-ship-phase` unless the change is started, open and in a phase of kind `ship`, and with `phase-incomplete` listing every failing exit condition of that phase (its gate under "Gates on phase exit", its exit checks and the dependency rule of "Dependency block before build") as `nextPhase` evaluates them. It SHALL close the change as `merged` with the sha and time, record a `merged` row and publish `change.merged`; after commit its main session, whichever session that is by then, SHALL be closed through `MainSessions.close`. In the same transaction, the change's spec delta SHALL become new doc versions and the work that follows a merge SHALL be stored, through the `ChangeClosing` port; when the port refuses the delta, the result MUST be `phase-incomplete` listing its issues and nothing is stored. Dependents SHALL see the dependency as satisfied from then on.

#### Scenario: Merge needs the Ship gate
- **WHEN** a change in its `ship` phase (gate `human`) without an approved Ship gate is recorded merged
- **THEN** the result is `phase-incomplete` listing the missing gate approval and the change stays open

#### Scenario: Merge satisfies dependents
- **WHEN** change A in its `ship` phase with an approved Ship gate is recorded merged at sha `abc`, and change B (not started) depends only on A
- **THEN** A is `done`, `change.merged` with `abc` is published and B's status is `ready`

#### Scenario: Merge and doc versions commit together
- **WHEN** storing the merged change fails after its delta was applied
- **THEN** the change is still open, its delta is unchanged, no doc version was created and no event is published

#### Scenario: Refused delta keeps the change open
- **WHEN** the closing port refuses the delta with a conflict
- **THEN** the result is `phase-incomplete` listing it and the change stays open

### Requirement: Phase entry Input
After a phase move commits, the service SHALL render the phase entry through `PhaseEntries` and enqueue it to the change's current main session through `InputSink` as an `instruction` with key `change:<change id>:phase:<phase id>:<iteration>` and trigger `phase` with that key as id. `nextPhase` SHALL send it for the entered phase; `returnToPhase` only when the change moved, with the phase returned from and the reason. A refused move, a `stuck-raised` return and `recordMerge` MUST NOT send it.

#### Scenario: Next phase sends the phase entry with its milestone
- **WHEN** a change in `plan` with main session `s-1` moves to `build` iteration 1 through `nextPhase`
- **THEN** the phase entries fake was asked for `build` iteration 1 without a return, and one Input with key `change:<id>:phase:build:1`, the rendered text and trigger `phase` `change:<id>:phase:build:1` is enqueued for `s-1`

#### Scenario: Return sends the phase entry with the return
- **WHEN** a change in `review` returns to `plan` with reason `U3 needs a new unit` and is moved to `plan` iteration 2
- **THEN** the phase entries fake was asked for `plan` iteration 2 returned from `review` with that reason, and one Input with key `change:<id>:phase:plan:2` and trigger `phase` is enqueued

#### Scenario: Stuck raised sends no phase entry
- **WHEN** a return over the iterations cap ends with outcome `stuck-raised`
- **THEN** no phase entry is rendered and no Input is enqueued

#### Scenario: Refused move sends nothing
- **WHEN** `nextPhase` is refused with `phase-incomplete`
- **THEN** no phase entry is rendered and no Input is enqueued

#### Scenario: Merge sends no phase entry
- **WHEN** a merge is recorded for a change in its last phase
- **THEN** no phase entry is rendered and no Input is enqueued

#### Scenario: Phase entry reaches the successor
- **WHEN** the main session of a change in `define` was replaced at an app start and the change moves to `plan`
- **THEN** the successor receives one phase entry of `plan`, and the earlier session none

### Requirement: Phase entry failures after commit
When the phase entry render or enqueue fails, or the change has no main session, the service SHALL log a warning with ids and the code only, and the result of `nextPhase` or `returnToPhase` MUST be unchanged; the move is never refused or rolled back for it. The phase entry key is stable per change, phase and iteration, so a repeated enqueue SHALL store one Input.

#### Scenario: Failed render does not refuse the move
- **WHEN** the phase entries fake answers `unavailable` while a change moves from `plan` to `build`
- **THEN** the result is the change in `build`, no Input is enqueued, and one warning names the change id and the code

#### Scenario: Refused enqueue does not refuse the move
- **WHEN** the Input sink fake refuses the next enqueue while a change moves from `plan` to `build`
- **THEN** the result is the change in `build`, and one warning names the change id and the code

#### Scenario: Change without a main session
- **WHEN** a started change whose main session was not opened moves from `plan` to `build`
- **THEN** the result is the change in `build`, no phase entry is rendered, and one warning names the change id

#### Scenario: Repeated entry is enqueued once
- **WHEN** the phase entry Input of `build` iteration 1 is enqueued twice for the same session
- **THEN** the session has one Input with that key

### Requirement: Status reasons
A change's status reasons SHALL be derived on read, never stored or set, and every applying reason SHALL be listed. Reasons from the change and the project's settings: `dependency-abandoned` (per abandoned dependency of an open change, whatever `dependencyBlock`), `dependency-not-merged` (per unmerged dependency, when the block applies: any open change with `dependencyBlock` `start`, or a change with a `dependency-wait` row in its current phase iteration with `build`), `paused`, `main-session-missing` (started, main session never opened) and `ready` (not started, no blocking dependency). Reasons from every bound `StatusSignalSource`: `open-request`, `worker-running`, `external-wait`, `work-queued` and `system-problem`, each with a detail.

#### Scenario: Signals and the change both give reasons
- **WHEN** a started change with a session has a `system-problem` signal `worktree-dirty`
- **THEN** its only reason is `system-problem` with detail `worktree-dirty`
