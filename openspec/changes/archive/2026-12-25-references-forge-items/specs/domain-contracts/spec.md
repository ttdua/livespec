## MODIFIED Requirements

### Requirement: Domain event catalog
The root entry SHALL define every domain event as `{ id, type, occurredAt, projectId, payload }` discriminated by `type`, export `DomainEvent` as the union of a closed catalog and `EVENT_TYPES` listing its types, and give each type the payload below. A change that needs another event MUST add it to this catalog and this requirement. The application, not an agent, SHALL set the identifiers and counts of `review.finished`, `unit.attempt-finished` and `decider.decided` from its own state; `review.finished` carries `unitId` only when the review was dispatched for one unit.

#### Scenario: Catalog is closed and complete
- **WHEN** `EVENT_TYPES` is read
- **THEN** it lists exactly these 51 types, with no duplicates: `project.added`, `shaping.opened`, `shaping.approved`, `shaping.activated`, `shaping.declined`, `shaping.step-recorded`, `change.created`, `change.started`, `change.paused`, `change.resumed`, `change.interrupted`, `change.phase-entered`, `change.abandoned`, `change.merged`, `change.priority-changed`, `change.dependencies-changed`, `change.phase-returned`, `change.session-replaced`, `change.step-recorded`, `request.opened`, `request.answered`, `request.revised`, `request.changes-requested`, `request.withdrawn`, `verify.started`, `verify.output`, `verify.finished`, `input.queued`, `session.created`, `session.ended`, `pull-request.checks-changed`, `doc.version-created`, `project.settings-changed`, `review.finished`, `unit.attempt-finished`, `decider.decided`, `specs.exported`, `input.state-changed`, `message.routed`, `doc.delta-changed`, `doc.locks-changed`, `project.clone-progress`, `project.clone-finished`, `session.activity`, `project.removed`, `units.changed`, `chat.message-posted`, `reviews.changed`, `scouts.changed`, `session.state-changed`, `forge-item.changed`

#### Scenario: Payloads carry their subjects
- **WHEN** the payload types are read
- **THEN** `project.added` has `repo`; `shaping.opened` has `shapingId`; `shaping.approved` has `shapingId` and `changeIds`; `shaping.activated` and `shaping.declined` have `shapingId`; `shaping.step-recorded` has `shapingId` and `step` (`sources-added`, `related-issues-recorded`, `findings-recorded`, `brief-submitted`, `changes-requested` or `progress`); `change.created` has `changeId`, `name` and optional `shapingId`; `change.started`, `change.paused`, `change.resumed`, `change.interrupted` and `change.abandoned` have `changeId`; `change.phase-entered` has `changeId`, `phaseId` and `phaseKind`; `change.merged` has `changeId` and `sha`; `change.priority-changed` has `changeId` and `priority`; `change.dependencies-changed` has `changeId` and `dependsOn` (the full new list of change ids); `change.phase-returned` has `changeId`, `phaseId`, `phaseKind`, `iteration` (the iteration number of the phase entered again) and `reason`; `change.session-replaced` has `changeId` and `sessionId` (the new main session); `change.step-recorded` has `changeId` and `step` (`context-amended`, `session-opened`, `dependency-wait` or `stuck-raised`); `request.opened` has `requestId`, `kind` and optional `changeId` and `shapingId`; `request.answered` has `requestId` and `optionId`; `request.revised` has `requestId`, `round` and `revision`; `request.changes-requested` has `requestId` and `round`; `request.withdrawn` has `requestId`; `verify.started` has `runId`, `changeId` and optional `unitId`; `verify.output` has `runId`, `changeId` and `tail` (the current redacted output tail of a running Verify); `verify.finished` has `runId`, `changeId`, optional `unitId` and `outcome` (`green`, `red` or `cannot-run`); `input.queued` has `inputId` and `sessionId`; `session.created` has `sessionId`, `role`, `model` and `effort`; `session.ended` has `sessionId` and `reason` (`closed`, `exited` or `failed`); `session.activity` has `sessionId` and `version` (the session's activity version after the latest change); `pull-request.checks-changed` has `changeId`, `number` and `state` (`pending`, `success` or `failure`); `doc.version-created` has `docId` and `version`; `doc.delta-changed` has `changeId` and `itemIds` (the items whose delta operations changed); `doc.locks-changed` has `changeId`; `project.settings-changed` has `version` (the new project settings version) and `changed` (the names of the changed project settings, such as `mode` or `planGate`); `review.finished` has `changeId`, optional `unitId`, `phaseKind`, optional `persona`, `round` and `findings` (the number of findings recorded in the round); `unit.attempt-finished` has `changeId`, `unitId`, `round` (1 for the first attempt) and `outcome` (`green` or `red`); `decider.decided` has `decision` (`session`, `effort`, `build-mode` or `scoring`), `entry` (the answering decider entry, or `rules`), `failedEntries` (the entries that failed before it, in order) and optional `tier` (`requested` and `used`, present only when a session decision moved to another tier); `specs.exported` has `changeId` and `sha` (the export commit); `input.state-changed` has `inputId`, `sessionId` (the session the transition concerns) and `state` (`delivered`, `read`, `acknowledged`, `transferred` or `requeued`); `message.routed` has `messageId`, `decision` (`reply`, `command`, `attach` or `shape`) and optional `changeId` (only for `attach`); `project.clone-progress` has `repo`, `phase` (`counting`, `receiving` or `resolving`) and `percent` (an integer from 0 to 100) of a main clone in progress; `project.clone-finished` has `repo` and `outcome` (`succeeded`, `failed` or `cancelled`); `project.removed` has `repo`; `units.changed` has `changeId` and `version` (the change's unit plan version after the write); `chat.message-posted` has `messageId` and `author` (`user` or `orchestrator`); `reviews.changed` has `changeId` and `version` (the change's review version after the write); `scouts.changed` has `surveyId` (a session id) and `version` (the survey's version after the write); `session.state-changed` has `sessionId`, `state` (`pending`, `starting`, `idle`, `running`, `resting`, `closed` or `failed`) and exactly one of `changeId` and `shapingId`; `forge-item.changed` has `kind` (`issue` or `pull-request`), `number` and `version` (the version of the stored copy after the write)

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

#### Scenario: Forge item changed event
- **WHEN** a `forge-item.changed` event is sampled for pull request 30
- **THEN** it has `kind` `pull-request`, `number` 30 and `version` and type-checks as a `DomainEvent`

### Requirement: ForgePort issues
`ForgePort` SHALL represent one forge account and offer, per `RepoRef`: list reachable repositories; list open issues, search issues by text, and get an issue with its labels and comments; list the open issues and pull requests together and search issues and pull requests together by text (open and closed, at most 50 hits), each item with its number, kind (`issue` or `pull-request`), title, state (`open`, `closed` or `merged`) and URL; read many issues and pull requests by number together, each with those fields and its body and without its comments; create an issue; ensure a label exists, add labels to and remove a label from an issue; comment on an issue or pull request; and close an issue. Issue lists and searches MUST NOT include pull requests; the combined list MUST include only open items and both kinds. The read by number MUST return each found item once, MUST leave out the numbers the repository does not have, MUST fail with `not-found` when the repository itself is not found, and MUST answer an empty list of numbers with no item.

#### Scenario: Created issue reads back
- **WHEN** an issue is created with title `T` and body `B` and then read
- **THEN** it is open, has title `T`, and its body ends with `B`

#### Scenario: Labels are added and removed
- **WHEN** label `livespec:x` is ensured, added to an issue, then removed
- **THEN** the issue lists the label after the add and not after the removal, and ensuring the same label again succeeds

#### Scenario: Search finds an issue by its title
- **WHEN** an issue titled with a unique word is created and issues are searched for that word, retrying for at most the fixture's settle time
- **THEN** the result contains that issue

#### Scenario: Open issues are listed
- **WHEN** two issues and one pull request are created and the open issues are listed
- **THEN** both issues are in the list and the pull request is not

#### Scenario: Closed issue leaves the open list
- **WHEN** an issue is closed
- **THEN** reading it reports `closed` and the open issue list does not contain it

#### Scenario: Reachable repositories include the fixture
- **WHEN** the reachable repositories are listed
- **THEN** the fixture repository is among them

#### Scenario: Open issues and pull requests are listed together
- **WHEN** two issues and one pull request are created, one of the issues is closed, and the open items are listed
- **THEN** the list holds the open issue with kind `issue` and the pull request with kind `pull-request`, and not the closed issue

#### Scenario: Search finds a pull request by its title
- **WHEN** a pull request titled with a unique word is created and items are searched for that word, retrying for at most the fixture's settle time
- **THEN** the result contains that pull request with kind `pull-request`

#### Scenario: Items are read by number
- **WHEN** an open issue, a closed issue and a pull request are read by number together with a number that does not exist and one of the numbers repeated
- **THEN** the answer holds exactly the three items, each once with its kind, title, state and body

#### Scenario: Items of an unknown repository
- **WHEN** items are read by number in a repository that does not exist
- **THEN** the call fails with `not-found`
