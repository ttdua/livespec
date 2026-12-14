## MODIFIED Requirements

### Requirement: Domain event catalog
The root entry SHALL define every domain event as `{ id, type, occurredAt, projectId, payload }` discriminated by `type`, export `DomainEvent` as the union of a closed catalog and `EVENT_TYPES` listing its types, and give each type the payload below. A change that needs another event MUST add it to this catalog and this requirement. The application, not an agent, SHALL set the identifiers and counts of `review.finished`, `unit.attempt-finished` and `decider.decided` from its own state; `review.finished` carries `unitId` only when the review was dispatched for one unit.

#### Scenario: Catalog is closed and complete
- **WHEN** `EVENT_TYPES` is read
- **THEN** it lists exactly these 38 types, with no duplicates: `project.added`, `shaping.opened`, `shaping.approved`, `change.created`, `change.started`, `change.paused`, `change.resumed`, `change.interrupted`, `change.phase-entered`, `change.abandoned`, `change.merged`, `change.priority-changed`, `change.dependencies-changed`, `change.phase-returned`, `change.session-replaced`, `change.step-recorded`, `request.opened`, `request.answered`, `verify.started`, `verify.output`, `verify.finished`, `input.queued`, `session.created`, `session.ended`, `pull-request.checks-changed`, `doc.version-created`, `project.settings-changed`, `review.finished`, `unit.attempt-finished`, `decider.decided`, `specs.exported`, `input.state-changed`, `message.routed`, `doc.delta-changed`, `doc.locks-changed`, `project.clone-progress`, `project.clone-finished`, `session.activity`

#### Scenario: Payloads carry their subjects
- **WHEN** the payload types are read
- **THEN** `project.added` has `repo`; `shaping.opened` has `shapingId`; `shaping.approved` has `shapingId` and `changeIds`; `change.created` has `changeId`, `name` and optional `shapingId`; `change.started`, `change.paused`, `change.resumed`, `change.interrupted` and `change.abandoned` have `changeId`; `change.phase-entered` has `changeId`, `phaseId` and `phaseKind`; `change.merged` has `changeId` and `sha`; `change.priority-changed` has `changeId` and `priority`; `change.dependencies-changed` has `changeId` and `dependsOn` (the full new list of change ids); `change.phase-returned` has `changeId`, `phaseId`, `phaseKind`, `iteration` (the iteration number of the phase entered again) and `reason`; `change.session-replaced` has `changeId` and `sessionId` (the new main session); `change.step-recorded` has `changeId` and `step` (`context-amended`, `session-opened`, `dependency-wait` or `stuck-raised`); `request.opened` has `requestId`, `kind` and optional `changeId` and `shapingId`; `request.answered` has `requestId` and `optionId`; `verify.started` has `runId`, `changeId` and optional `unitId`; `verify.output` has `runId`, `changeId` and `tail` (the current redacted output tail of a running Verify); `verify.finished` has `runId`, `changeId`, optional `unitId` and `outcome` (`green`, `red` or `cannot-run`); `input.queued` has `inputId` and `sessionId`; `session.created` has `sessionId`, `role`, `model` and `effort`; `session.ended` has `sessionId` and `reason` (`closed`, `exited` or `failed`); `session.activity` has `sessionId` and `version` (the session's activity version after the latest change); `pull-request.checks-changed` has `changeId`, `number` and `state` (`pending`, `success` or `failure`); `doc.version-created` has `docId` and `version`; `doc.delta-changed` has `changeId` and `itemIds` (the items whose delta operations changed); `doc.locks-changed` has `changeId`; `project.settings-changed` has `version` (the new project settings version) and `changed` (the names of the changed project settings, such as `mode` or `planGate`); `review.finished` has `changeId`, optional `unitId`, `phaseKind`, optional `persona`, `round` and `findings` (the number of findings recorded in the round); `unit.attempt-finished` has `changeId`, `unitId`, `round` (1 for the first attempt) and `outcome` (`green` or `red`); `decider.decided` has `decision` (`session`, `effort`, `build-mode` or `scoring`), `entry` (the answering decider entry, or `rules`), `failedEntries` (the entries that failed before it, in order) and optional `tier` (`requested` and `used`, present only when a session decision moved to another tier); `specs.exported` has `changeId` and `sha` (the export commit); `input.state-changed` has `inputId`, `sessionId` (the session the transition concerns) and `state` (`delivered`, `read`, `acknowledged`, `transferred` or `requeued`); `message.routed` has `messageId`, `decision` (`reply`, `command`, `attach` or `shape`) and optional `changeId` (only for `attach`); `project.clone-progress` has `repo`, `phase` (`counting`, `receiving` or `resolving`) and `percent` (an integer from 0 to 100) of a main clone in progress; `project.clone-finished` has `repo` and `outcome` (`succeeded`, `failed` or `cancelled`)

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

#### Scenario: Docs live signals
- **WHEN** a `doc.delta-changed` event and a `doc.locks-changed` event are sampled
- **THEN** the first has `changeId` and `itemIds`, the second has `changeId`, and each sample type-checks as a `DomainEvent`

#### Scenario: Decider event with a tier move
- **WHEN** a `decider.decided` event is sampled with tier `requested` `deep` and `used` `broad`, and another without a tier
- **THEN** both type-check as a `DomainEvent`

### Requirement: Decider decisions
`DeciderPort` SHALL offer four decisions, each identified by a request id: a session decision answered with a candidate model, an effort and a reason, and, when the decider gives them, an answered tier (`tier`) and a probability from 0 to 1 for each offered tier (`tierProbabilities`, keyed by tier), for each candidate (`modelProbabilities`, in candidate order) and for each offered effort (`effortProbabilities`); a session request SHALL carry its offered tiers; an effort decision for a running session, answered with an effort, a reason and, when the decider gives one, a probability from 0 to 1 for each offered effort (`probabilities`); a build-mode decision for a unit; and a model scoring answered with a tier, a score from 0 to 1 per capability tag and trait, the `effort-change-breaks-cache` trait (true, false, or absent when the decider gives no opinion) and a reason.

#### Scenario: Valid session answer is returned
- **WHEN** the decider's backend answers a session request with an offered candidate and an offered effort
- **THEN** the result is `ok` with that model, effort and reason

#### Scenario: Build-mode answer is returned
- **WHEN** the backend answers a build-mode request with `subagent`
- **THEN** the result is `ok` with build mode `subagent`

#### Scenario: Scoring answer is returned
- **WHEN** the backend answers a scoring request with a tier and a score for every tag and trait
- **THEN** the result is `ok` with that tier and those scores

#### Scenario: Scoring carries the cache-breaking trait
- **WHEN** the backend answers a scoring request with `effortChangeBreaksCache: true`, and another without the field
- **THEN** the first result is `ok` with the trait true, and the second is `ok` without the trait

#### Scenario: Effort answer carries probabilities
- **WHEN** the backend answers an effort request offering `low`, `medium` and `high` with effort `medium` and probabilities `low` 0.2, `medium` 0.5 and `high` 0.3, and another answer without `probabilities`
- **THEN** the first result is `ok` with those probabilities, and the second is `ok` without them

#### Scenario: Fake returns the probabilities
- **WHEN** the scripted decider is arranged with an effort answer that carries probabilities and is asked for that effort
- **THEN** the result holds the same probabilities, as a copy that does not share the arranged object

#### Scenario: Session answer carries probabilities
- **WHEN** the backend answers a session request offering tiers `basic`, `broad` and `deep` and two candidates with tier probabilities 0.2, 0.5 and 0.3, model probabilities 0.7 and 0.3 and effort probabilities over the offered efforts, and another answer without probabilities
- **THEN** the first result is `ok` with those probabilities in the same keys and order, and the second is `ok` without them

#### Scenario: Fake returns the session probabilities
- **WHEN** the scripted decider is arranged with a session answer that carries a tier and tier, model and effort probabilities and is asked for that session
- **THEN** the result holds the same tier and probabilities, as a copy that does not share the arranged object

### Requirement: Decider answer validation
A successful decision MUST name only a candidate and an effort that its request offered, and a scoring MUST score every tag and trait within 0 to 1; any other answer MUST be returned as an error with code `invalid-answer`. When an effort answer carries `probabilities`, its keys MUST be exactly the offered efforts and each value MUST be a finite number from 0 to 1; otherwise the answer is invalid. A session answer MUST name a model and an effort. When a session answer carries `tier` it MUST be an offered tier; when it carries `tierProbabilities` their keys MUST be exactly the offered tiers, `modelProbabilities` MUST hold one value per candidate, and `effortProbabilities` keys MUST be exactly the offered efforts, each value a finite number from 0 to 1; otherwise the answer is invalid. `DeciderPort` failures SHALL use only the codes `timeout`, `unavailable` and `invalid-answer`.

#### Scenario: Answer naming an unoffered model is invalid
- **WHEN** the backend answers a session request with a model that is not among the candidates
- **THEN** the result is an error with code `invalid-answer`

#### Scenario: Answer naming an unoffered effort is invalid
- **WHEN** the backend answers a session or effort request with an effort the request did not offer
- **THEN** the result is an error with code `invalid-answer`

#### Scenario: Out-of-set values are invalid
- **WHEN** the backend answers a scoring request with a tier that is not a model tier or a cache-breaking trait that is present and not a boolean (for example `"unknown"`), or a build-mode request with a value that is not a build mode
- **THEN** the result is an error with code `invalid-answer`

#### Scenario: Incomplete scoring is invalid
- **WHEN** the backend answers a scoring request without a score for one of the 18 tags and traits, or with a score outside 0 to 1
- **THEN** the result is an error with code `invalid-answer`

#### Scenario: Invalid probabilities are invalid
- **WHEN** the backend answers an effort request offering `low` and `high` with probabilities that miss `high`, name an unoffered effort, or hold a value above 1
- **THEN** the result is an error with code `invalid-answer`

#### Scenario: Timeout is a value
- **WHEN** the backend does not answer within its timeout
- **THEN** the result is an error with code `timeout`

#### Scenario: Invalid session probabilities are invalid
- **WHEN** the backend answers a session request with an answered tier or tier probabilities naming a tier that was not offered, model probabilities with fewer values than candidates, or no effort
- **THEN** the result is an error with code `invalid-answer`
