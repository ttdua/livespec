## MODIFIED Requirements

### Requirement: Branded identifiers
The package SHALL provide a branded identifier type per entity kind (`project`, `shaping`, `change`, `unit`, `request`, `input`, `session`, `event`, `agent`, `doc`, `verify-run`, `usage-record`, `review`, `finding`) that is not assignable to another kind. Identifiers defined by a workflow pack or a request (phase ids, option ids) are plain strings. `parseId(kind, raw)` SHALL brand a string of 1 to 200 characters without whitespace or control characters, and MUST return `invalid-id` for any other string.

#### Scenario: Valid raw id is branded
- **WHEN** `parseId("change", "chg-42")` is called
- **THEN** it returns `ok` with the value `chg-42` typed as a change id

#### Scenario: Invalid raw id is rejected
- **WHEN** `parseId` is called with an empty string, a string containing a space, or a string of 201 characters
- **THEN** it returns an error with code `invalid-id`

#### Scenario: Kinds do not mix
- **WHEN** a unit id is passed where a change id is expected and the package is type-checked
- **THEN** the typecheck fails

#### Scenario: Review ids
- **WHEN** `parseId("review", "review-1")` and `parseId("finding", "finding-1")` are called
- **THEN** both return `ok`, typed as a review id and a finding id

### Requirement: Domain event catalog
The root entry SHALL define every domain event as `{ id, type, occurredAt, projectId, payload }` discriminated by `type`, export `DomainEvent` as the union of a closed catalog and `EVENT_TYPES` listing its types, and give each type the payload below. A change that needs another event MUST add it to this catalog and this requirement. The application, not an agent, SHALL set the identifiers and counts of `review.finished`, `unit.attempt-finished` and `decider.decided` from its own state; `review.finished` carries `unitId` only when the review was dispatched for one unit.

#### Scenario: Catalog is closed and complete
- **WHEN** `EVENT_TYPES` is read
- **THEN** it lists exactly these 48 types, with no duplicates: `project.added`, `shaping.opened`, `shaping.approved`, `shaping.activated`, `shaping.declined`, `shaping.step-recorded`, `change.created`, `change.started`, `change.paused`, `change.resumed`, `change.interrupted`, `change.phase-entered`, `change.abandoned`, `change.merged`, `change.priority-changed`, `change.dependencies-changed`, `change.phase-returned`, `change.session-replaced`, `change.step-recorded`, `request.opened`, `request.answered`, `request.revised`, `request.changes-requested`, `request.withdrawn`, `verify.started`, `verify.output`, `verify.finished`, `input.queued`, `session.created`, `session.ended`, `pull-request.checks-changed`, `doc.version-created`, `project.settings-changed`, `review.finished`, `unit.attempt-finished`, `decider.decided`, `specs.exported`, `input.state-changed`, `message.routed`, `doc.delta-changed`, `doc.locks-changed`, `project.clone-progress`, `project.clone-finished`, `session.activity`, `project.removed`, `units.changed`, `chat.message-posted`, `reviews.changed`

#### Scenario: Payloads carry their subjects
- **WHEN** the payload types are read
- **THEN** `project.added` has `repo`; `shaping.opened` has `shapingId`; `shaping.approved` has `shapingId` and `changeIds`; `shaping.activated` and `shaping.declined` have `shapingId`; `shaping.step-recorded` has `shapingId` and `step` (`sources-added`, `related-issues-recorded`, `findings-recorded`, `brief-submitted` or `changes-requested`); `change.created` has `changeId`, `name` and optional `shapingId`; `change.started`, `change.paused`, `change.resumed`, `change.interrupted` and `change.abandoned` have `changeId`; `change.phase-entered` has `changeId`, `phaseId` and `phaseKind`; `change.merged` has `changeId` and `sha`; `change.priority-changed` has `changeId` and `priority`; `change.dependencies-changed` has `changeId` and `dependsOn` (the full new list of change ids); `change.phase-returned` has `changeId`, `phaseId`, `phaseKind`, `iteration` (the iteration number of the phase entered again) and `reason`; `change.session-replaced` has `changeId` and `sessionId` (the new main session); `change.step-recorded` has `changeId` and `step` (`context-amended`, `session-opened`, `dependency-wait` or `stuck-raised`); `request.opened` has `requestId`, `kind` and optional `changeId` and `shapingId`; `request.answered` has `requestId` and `optionId`; `request.revised` has `requestId`, `round` and `revision`; `request.changes-requested` has `requestId` and `round`; `request.withdrawn` has `requestId`; `verify.started` has `runId`, `changeId` and optional `unitId`; `verify.output` has `runId`, `changeId` and `tail` (the current redacted output tail of a running Verify); `verify.finished` has `runId`, `changeId`, optional `unitId` and `outcome` (`green`, `red` or `cannot-run`); `input.queued` has `inputId` and `sessionId`; `session.created` has `sessionId`, `role`, `model` and `effort`; `session.ended` has `sessionId` and `reason` (`closed`, `exited` or `failed`); `session.activity` has `sessionId` and `version` (the session's activity version after the latest change); `pull-request.checks-changed` has `changeId`, `number` and `state` (`pending`, `success` or `failure`); `doc.version-created` has `docId` and `version`; `doc.delta-changed` has `changeId` and `itemIds` (the items whose delta operations changed); `doc.locks-changed` has `changeId`; `project.settings-changed` has `version` (the new project settings version) and `changed` (the names of the changed project settings, such as `mode` or `planGate`); `review.finished` has `changeId`, optional `unitId`, `phaseKind`, optional `persona`, `round` and `findings` (the number of findings recorded in the round); `unit.attempt-finished` has `changeId`, `unitId`, `round` (1 for the first attempt) and `outcome` (`green` or `red`); `decider.decided` has `decision` (`session`, `effort`, `build-mode` or `scoring`), `entry` (the answering decider entry, or `rules`), `failedEntries` (the entries that failed before it, in order) and optional `tier` (`requested` and `used`, present only when a session decision moved to another tier); `specs.exported` has `changeId` and `sha` (the export commit); `input.state-changed` has `inputId`, `sessionId` (the session the transition concerns) and `state` (`delivered`, `read`, `acknowledged`, `transferred` or `requeued`); `message.routed` has `messageId`, `decision` (`reply`, `command`, `attach` or `shape`) and optional `changeId` (only for `attach`); `project.clone-progress` has `repo`, `phase` (`counting`, `receiving` or `resolving`) and `percent` (an integer from 0 to 100) of a main clone in progress; `project.clone-finished` has `repo` and `outcome` (`succeeded`, `failed` or `cancelled`); `project.removed` has `repo`; `units.changed` has `changeId` and `version` (the change's unit plan version after the write); `chat.message-posted` has `messageId` and `author` (`user` or `orchestrator`); `reviews.changed` has `changeId` and `version` (the change's review version after the write)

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
