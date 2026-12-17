## MODIFIED Requirements

### Requirement: Main session
After a Start commits, the service SHALL open the change's main session through the `MainSessions` port, store its id, enqueue the context package as an `instruction` Input with key `change:<change id>:context` through the `InputSink` port, its text ending with an `Incoming findings` section listing each finding the `IncomingFindings` port returns for the change (omitted when there is none), and then enqueue the phase entry of the change's current phase position (through the `PhaseEntries` port, without a return) with the key of "Phase entry Input". At Start the current position is the first phase at iteration 1, and its entry SHALL carry no effort trigger: the effort at Start was just decided. When `ensureMainSession` runs after the change moved on, the entry of the current position SHALL carry the `phase` trigger. Opening and enqueueing MUST be idempotent per change, so `ensureMainSession` can retry a Start whose session, context or phase entry step failed; storing the session SHALL record a `session-opened` row. `ensureMainSession` MUST be refused with `not-started` or `change-closed` in those states, SHALL succeed and enqueue nothing new when the session, the context Input and the phase entry Input of the current position exist, and SHALL return `session-unavailable` when a port fails. Until the session id is stored the change SHALL show reason `main-session-missing`. Replacing the main session SHALL be refused with `no-main-session` when none is stored, and otherwise SHALL call `MainSessions.replace` (which writes the handoff and moves unread Inputs), store the new session id, record a `session-replaced` timeline row and publish `change.session-replaced`.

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

#### Scenario: Incoming findings are delivered at Start
- **WHEN** a change created by a finding decision, with one incoming finding `f1` reported by the incoming findings fake, is started
- **THEN** its context Input ends with an `Incoming findings` section naming `f1`, and a change with no incoming finding has no such section
