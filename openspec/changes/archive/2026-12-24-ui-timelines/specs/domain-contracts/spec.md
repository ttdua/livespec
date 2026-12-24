## MODIFIED Requirements

### Requirement: Agent session updates
Subscribers of a session SHALL receive its updates in order: `turn-started` (input ids), `message`, `tool-call` (name, status and, on `completed` and `failed` only, optional `diffs`, each with a path, an optional old text and a new text, and an optional `output` text), `turn-ended` (reason `completed`, `interrupted` or `failed`, and the turn's `TokenUsage`), `warning`, `permission` (the tool title, the tool kind, the decision `allowed` or `denied` and the reason, never the tool arguments) and `exited`.

#### Scenario: Turn end carries usage
- **WHEN** a turn completes
- **THEN** its `turn-ended` update has reason `completed` and a `TokenUsage` value

#### Scenario: Permission update
- **WHEN** the in-memory fake emits a permission update for tool `Edit file` of kind `edit` denied with reason `outside-worktree`
- **THEN** subscribers receive a `permission` update with those values

#### Scenario: Tool call update carries its diff
- **WHEN** the in-memory fake emits a completed tool call `Edit a.ts` with one diff of `a.ts` and output `ok`, and a started tool call without them
- **THEN** subscribers receive both updates unchanged, the first with its diff and output

### Requirement: Domain event catalog
The root entry SHALL define every domain event as `{ id, type, occurredAt, projectId, payload }` discriminated by `type`, export `DomainEvent` as the union of a closed catalog and `EVENT_TYPES` listing its types, and give each type the payload below. A change that needs another event MUST add it to this catalog and this requirement. The application, not an agent, SHALL set the identifiers and counts of `review.finished`, `unit.attempt-finished` and `decider.decided` from its own state; `review.finished` carries `unitId` only when the review was dispatched for one unit.

#### Scenario: Catalog is closed and complete
- **WHEN** `EVENT_TYPES` is read
- **THEN** it lists exactly these 50 types, with no duplicates: `project.added`, `shaping.opened`, `shaping.approved`, `shaping.activated`, `shaping.declined`, `shaping.step-recorded`, `change.created`, `change.started`, `change.paused`, `change.resumed`, `change.interrupted`, `change.phase-entered`, `change.abandoned`, `change.merged`, `change.priority-changed`, `change.dependencies-changed`, `change.phase-returned`, `change.session-replaced`, `change.step-recorded`, `request.opened`, `request.answered`, `request.revised`, `request.changes-requested`, `request.withdrawn`, `verify.started`, `verify.output`, `verify.finished`, `input.queued`, `session.created`, `session.ended`, `pull-request.checks-changed`, `doc.version-created`, `project.settings-changed`, `review.finished`, `unit.attempt-finished`, `decider.decided`, `specs.exported`, `input.state-changed`, `message.routed`, `doc.delta-changed`, `doc.locks-changed`, `project.clone-progress`, `project.clone-finished`, `session.activity`, `project.removed`, `units.changed`, `chat.message-posted`, `reviews.changed`, `scouts.changed`, `session.state-changed`

#### Scenario: Payloads carry their subjects
- **WHEN** the payload types are read
- **THEN** `project.added` has `repo`; `shaping.opened` has `shapingId`; `shaping.approved` has `shapingId` and `changeIds`; `shaping.activated` and `shaping.declined` have `shapingId`; `shaping.step-recorded` has `shapingId` and `step` (`sources-added`, `related-issues-recorded`, `findings-recorded`, `brief-submitted`, `changes-requested` or `progress`); `change.created` has `changeId`, `name` and optional `shapingId`; `change.started`, `change.paused`, `change.resumed`, `change.interrupted` and `change.abandoned` have `changeId`; `change.phase-entered` has `changeId`, `phaseId` and `phaseKind`; `change.merged` has `changeId` and `sha`; `change.priority-changed` has `changeId` and `priority`; `change.dependencies-changed` has `changeId` and `dependsOn` (the full new list of change ids); `change.phase-returned` has `changeId`, `phaseId`, `phaseKind`, `iteration` (the iteration number of the phase entered again) and `reason`; `change.session-replaced` has `changeId` and `sessionId` (the new main session); `change.step-recorded` has `changeId` and `step` (`context-amended`, `session-opened`, `dependency-wait` or `stuck-raised`); `request.opened` has `requestId`, `kind` and optional `changeId` and `shapingId`; `request.answered` has `requestId` and `optionId`; `request.revised` has `requestId`, `round` and `revision`; `request.changes-requested` has `requestId` and `round`; `request.withdrawn` has `requestId`; `verify.started` has `runId`, `changeId` and optional `unitId`; `verify.output` has `runId`, `changeId` and `tail` (the current redacted output tail of a running Verify); `verify.finished` has `runId`, `changeId`, optional `unitId` and `outcome` (`green`, `red` or `cannot-run`); `input.queued` has `inputId` and `sessionId`; `session.created` has `sessionId`, `role`, `model` and `effort`; `session.ended` has `sessionId` and `reason` (`closed`, `exited` or `failed`); `session.activity` has `sessionId` and `version` (the session's activity version after the latest change); `pull-request.checks-changed` has `changeId`, `number` and `state` (`pending`, `success` or `failure`); `doc.version-created` has `docId` and `version`; `doc.delta-changed` has `changeId` and `itemIds` (the items whose delta operations changed); `doc.locks-changed` has `changeId`; `project.settings-changed` has `version` (the new project settings version) and `changed` (the names of the changed project settings, such as `mode` or `planGate`); `review.finished` has `changeId`, optional `unitId`, `phaseKind`, optional `persona`, `round` and `findings` (the number of findings recorded in the round); `unit.attempt-finished` has `changeId`, `unitId`, `round` (1 for the first attempt) and `outcome` (`green` or `red`); `decider.decided` has `decision` (`session`, `effort`, `build-mode` or `scoring`), `entry` (the answering decider entry, or `rules`), `failedEntries` (the entries that failed before it, in order) and optional `tier` (`requested` and `used`, present only when a session decision moved to another tier); `specs.exported` has `changeId` and `sha` (the export commit); `input.state-changed` has `inputId`, `sessionId` (the session the transition concerns) and `state` (`delivered`, `read`, `acknowledged`, `transferred` or `requeued`); `message.routed` has `messageId`, `decision` (`reply`, `command`, `attach` or `shape`) and optional `changeId` (only for `attach`); `project.clone-progress` has `repo`, `phase` (`counting`, `receiving` or `resolving`) and `percent` (an integer from 0 to 100) of a main clone in progress; `project.clone-finished` has `repo` and `outcome` (`succeeded`, `failed` or `cancelled`); `project.removed` has `repo`; `units.changed` has `changeId` and `version` (the change's unit plan version after the write); `chat.message-posted` has `messageId` and `author` (`user` or `orchestrator`); `reviews.changed` has `changeId` and `version` (the change's review version after the write); `scouts.changed` has `surveyId` (a session id) and `version` (the survey's version after the write); `session.state-changed` has `sessionId`, `state` (`pending`, `starting`, `idle`, `running`, `resting`, `closed` or `failed`) and exactly one of `changeId` and `shapingId`

#### Scenario: Session activity event
- **WHEN** a `session.activity` event is sampled
- **THEN** it has `sessionId` and `version` and type-checks as a `DomainEvent`

#### Scenario: Handlers switch exhaustively
- **WHEN** a function switches over `DomainEvent["type"]` with an exhaustiveness check and one catalog type is not handled
- **THEN** the typecheck fails

#### Scenario: Workflow outcome events
- **WHEN** a unit-scoped review, a whole-change review, a finished unit attempt and a decider decision are sampled as events
- **THEN** the unit review's `review.finished` has a `unitId`, the whole-change review's has none, `unit.attempt-finished` has `round` and `outcome`, and `decider.decided` has `decision`, `entry` and `failedEntries`, and each sample type-checks as a `DomainEvent`

#### Scenario: Input and routing events
- **WHEN** an `input.state-changed` event for a transfer and a `message.routed` event for an `attach` and for a `reply` are sampled
- **THEN** the first has `inputId`, `sessionId` and `state` `transferred`, the `attach` one has a `changeId`, the `reply` one has none, and each sample type-checks as a `DomainEvent`

#### Scenario: Change lifecycle events
- **WHEN** a `change.priority-changed`, a `change.dependencies-changed`, a `change.phase-returned`, a `change.session-replaced` and a `change.step-recorded` event are sampled
- **THEN** the first has `changeId` and `priority`, the second `changeId` and `dependsOn`, the third `changeId`, `phaseId`, `phaseKind`, `iteration` and `reason`, the fourth `changeId` and `sessionId`, the fifth `changeId` and `step`, and each sample type-checks as a `DomainEvent`

#### Scenario: Request round events
- **WHEN** a `request.revised`, a `request.changes-requested` and a `request.withdrawn` event are sampled
- **THEN** the first has `requestId`, `round` and `revision`, the second `requestId` and `round`, the third `requestId`, and each sample type-checks as a `DomainEvent`

#### Scenario: Docs live signals
- **WHEN** a `doc.delta-changed` event and a `doc.locks-changed` event are sampled
- **THEN** the first has `changeId` and `itemIds`, the second has `changeId`, and each sample type-checks as a `DomainEvent`

#### Scenario: Shaping lifecycle events
- **WHEN** a `shaping.activated`, a `shaping.declined` and a `shaping.step-recorded` event are sampled
- **THEN** the first two have `shapingId`, the third has `shapingId` and `step`, and each sample type-checks as a `DomainEvent`

#### Scenario: Decider event with a tier move
- **WHEN** a `decider.decided` event is sampled with tier `requested` `deep` and `used` `broad`, and another without a tier
- **THEN** both type-check as a `DomainEvent`

#### Scenario: Project removed event
- **WHEN** a `project.removed` event is sampled
- **THEN** it has `repo` and type-checks as a `DomainEvent`

#### Scenario: Units changed event
- **WHEN** a `units.changed` event is sampled
- **THEN** it has `changeId` and `version` and type-checks as a `DomainEvent`

#### Scenario: Chat message event
- **WHEN** a `chat.message-posted` event is sampled for a user message
- **THEN** it has `messageId` and `author` `user` and type-checks as a `DomainEvent`

#### Scenario: Reviews changed event
- **WHEN** a `reviews.changed` event is sampled
- **THEN** it has `changeId` and `version` and type-checks as a `DomainEvent`

#### Scenario: Scouts changed event
- **WHEN** a `scouts.changed` event is sampled
- **THEN** it has `surveyId` and `version` and type-checks as a `DomainEvent`

#### Scenario: Session state event
- **WHEN** a `session.state-changed` event is sampled for a session of a change and for one of a Shaping
- **THEN** the first has `sessionId`, `state` and `changeId`, the second `sessionId`, `state` and `shapingId`, and each sample type-checks as a `DomainEvent`
