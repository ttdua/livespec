## ADDED Requirements

### Requirement: Phase entry Input
After a phase move commits, the service SHALL render the phase entry through `PhaseEntries` and enqueue it to the main session through `InputSink` as an `instruction` with key `change:<change id>:phase:<phase id>:<iteration>` and trigger `phase` with that key as id. `nextPhase` SHALL send it for the entered phase; `returnToPhase` only when the change moved, with the phase returned from and the reason. A refused move, a `stuck-raised` return and `recordMerge` MUST NOT send it.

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

### Requirement: Phase entry failures after commit
When the phase entry render or enqueue fails, or the change has no main session, the service SHALL log a warning with ids and the code only, and the result of `nextPhase` or `returnToPhase` MUST be unchanged; the move is never refused or rolled back for it. The phase entry key is stable per change, phase and iteration, so a repeated enqueue SHALL store one Input.

#### Scenario: Failed render does not refuse the move
- **WHEN** the phase entries fake answers `unavailable` while a change moves from `plan` to `build`
- **THEN** the result is the change in `build`, no Input is enqueued, and one warning names the change id and the code

#### Scenario: Refused enqueue does not refuse the move
- **WHEN** the Input sink fake refuses the next enqueue while a change moves from `plan` to `build`
- **THEN** the result is the change in `build`, and one warning names the change id and the code

#### Scenario: Change without a main session
- **WHEN** a started change whose main session is not stored moves from `plan` to `build`
- **THEN** the result is the change in `build`, no phase entry is rendered, and one warning names the change id

#### Scenario: Repeated entry is enqueued once
- **WHEN** the phase entry Input of `build` iteration 1 is enqueued twice for the same session
- **THEN** the session has one Input with that key

## MODIFIED Requirements

### Requirement: Main session
After a Start commits, the service SHALL open the change's main session through the `MainSessions` port, store its id, enqueue the context package as an `instruction` Input with key `change:<change id>:context` through the `InputSink` port, and then enqueue the phase entry of the change's current phase position (through the `PhaseEntries` port, without a return) with the key of "Phase entry Input". At Start the current position is the first phase at iteration 1, and its entry SHALL carry no effort trigger: the effort at Start was just decided. When `ensureMainSession` runs after the change moved on, the entry of the current position SHALL carry the `phase` trigger. Opening and enqueueing MUST be idempotent per change, so `ensureMainSession` can retry a Start whose session, context or phase entry step failed; storing the session SHALL record a `session-opened` row. `ensureMainSession` MUST be refused with `not-started` or `change-closed` in those states, SHALL succeed and enqueue nothing new when the session, the context Input and the phase entry Input of the current position exist, and SHALL return `session-unavailable` when a port fails. Until the session id is stored the change SHALL show reason `main-session-missing`. Replacing the main session SHALL be refused with `no-main-session` when none is stored, and otherwise SHALL call `MainSessions.replace` (which writes the handoff and moves unread Inputs), store the new session id, record a `session-replaced` timeline row and publish `change.session-replaced`.

#### Scenario: Start opens the session and delivers the package
- **WHEN** a change is started and the main sessions fake opens session `s-1`
- **THEN** the change stores `s-1`, and the Inputs enqueued for `s-1` are, in order, the `instruction` with key `change:<id>:context` and the first phase entry with key `change:<id>:phase:<first phase id>:1`, neither with an effort trigger

#### Scenario: A failed session open is retried
- **WHEN** the main sessions fake answers `unavailable` on Start and then succeeds on `ensureMainSession`
- **THEN** after Start the change is started with reason `main-session-missing`, and after `ensureMainSession` it stores the session and exactly one context Input and one first phase entry Input exist

#### Scenario: A failed first phase entry is retried
- **WHEN** the phase entries fake answers `unavailable` on Start and then succeeds on `ensureMainSession`
- **THEN** after Start the change stores its session with one context Input, and after `ensureMainSession` exactly one context Input and one first phase entry Input exist

#### Scenario: Retry after the change moved delivers the current phase
- **WHEN** a change without a stored main session moves from `define` to `plan`, and `ensureMainSession` then opens session `s-1`
- **THEN** `s-1` receives the context Input and the phase entry with key `change:<id>:phase:plan:1` and trigger `phase`, and no entry for `define`

#### Scenario: New main session
- **WHEN** the main session of a started change is replaced and the fake returns `s-2`
- **THEN** the change stores `s-2`, the timeline has a `session-replaced` row and `change.session-replaced` with `s-2` is published
