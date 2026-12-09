## MODIFIED Requirements

### Requirement: Domain event catalog
The root entry SHALL define every domain event as `{ id, type, occurredAt, projectId, payload }` discriminated by `type`, export `DomainEvent` as the union of a closed catalog and `EVENT_TYPES` listing its types, and give each type the payload below. A change that needs another event MUST add it to this catalog and this requirement. The application, not an agent, SHALL set the identifiers and counts of `review.finished`, `unit.attempt-finished` and `decider.decided` from its own state; `review.finished` carries `unitId` only when the review was dispatched for one unit.

#### Scenario: Catalog is closed and complete
- **WHEN** `EVENT_TYPES` is read
- **THEN** it lists exactly these 26 types, with no duplicates: `project.added`, `shaping.opened`, `shaping.approved`, `change.created`, `change.started`, `change.paused`, `change.resumed`, `change.interrupted`, `change.phase-entered`, `change.abandoned`, `change.merged`, `request.opened`, `request.answered`, `verify.started`, `verify.output`, `verify.finished`, `input.queued`, `session.created`, `session.ended`, `pull-request.checks-changed`, `doc.version-created`, `project.settings-changed`, `review.finished`, `unit.attempt-finished`, `decider.decided`, `specs.exported`

#### Scenario: Payloads carry their subjects
- **WHEN** the payload types are read
- **THEN** `project.added` has `repo`; `shaping.opened` has `shapingId`; `shaping.approved` has `shapingId` and `changeIds`; `change.created` has `changeId`, `name` and optional `shapingId`; `change.started`, `change.paused`, `change.resumed`, `change.interrupted` and `change.abandoned` have `changeId`; `change.phase-entered` has `changeId`, `phaseId` and `phaseKind`; `change.merged` has `changeId` and `sha`; `request.opened` has `requestId`, `kind` and optional `changeId` and `shapingId`; `request.answered` has `requestId` and `optionId`; `verify.started` has `runId`, `changeId` and optional `unitId`; `verify.output` has `runId`, `changeId` and `tail` (the current redacted output tail of a running Verify); `verify.finished` has `runId`, `changeId`, optional `unitId` and `outcome` (`green`, `red` or `cannot-run`); `input.queued` has `inputId` and `sessionId`; `session.created` has `sessionId`, `role`, `model` and `effort`; `session.ended` has `sessionId` and `reason` (`closed`, `exited` or `failed`); `pull-request.checks-changed` has `changeId`, `number` and `state` (`pending`, `success` or `failure`); `doc.version-created` has `docId` and `version`; `project.settings-changed` has `version` (the new project settings version) and `changed` (the names of the changed project settings, such as `mode` or `planGate`); `review.finished` has `changeId`, optional `unitId`, `phaseKind`, optional `persona`, `round` and `findings` (the number of findings recorded in the round); `unit.attempt-finished` has `changeId`, `unitId`, `round` (1 for the first attempt) and `outcome` (`green` or `red`); `decider.decided` has `decision` (`session`, `effort`, `build-mode` or `scoring`), `entry` (the answering decider entry, or `rules`) and `failedEntries` (the entries that failed before it, in order); `specs.exported` has `changeId` and `sha` (the export commit)

#### Scenario: Handlers switch exhaustively
- **WHEN** a function switches over `DomainEvent["type"]` with an exhaustiveness check and one catalog type is not handled
- **THEN** the typecheck fails

#### Scenario: Workflow outcome events
- **WHEN** a unit-scoped review, a whole-change review, a finished unit attempt and a decider decision are sampled as events
- **THEN** the unit review's `review.finished` has a `unitId`, the whole-change review's has none, `unit.attempt-finished` has `round` and `outcome`, and `decider.decided` has `decision`, `entry` and `failedEntries`, and each sample type-checks as a `DomainEvent`

### Requirement: Verify output tail
Every Verify outcome SHALL carry its duration and the last at most 8192 bytes of the combined output, in which every occurrence of a non-empty secret MUST be replaced by `[redacted]` before truncation. A `VerifyRequest` MAY carry an `onOutput(tail)` callback; while the command runs, the port SHALL call it with the current output tail under the same redaction and size rules, and a callback that throws MUST NOT change the outcome. `ScriptedVerify` SHALL call it once with its scripted tail before it resolves.

#### Scenario: Secrets are redacted
- **WHEN** a command prints a secret passed in the secrets list
- **THEN** the output tail contains `[redacted]` and not the secret

#### Scenario: Output is truncated to its tail
- **WHEN** a command prints more than 8192 bytes ending with a known line
- **THEN** the output tail is at most 8192 bytes long and ends with that line

#### Scenario: Progress tail is redacted
- **WHEN** a command prints a secret passed in the secrets list, with an `onOutput` callback
- **THEN** the callback is called at least once, and no tail it receives contains the secret

#### Scenario: Throwing progress callback is ignored
- **WHEN** the passing command runs with an `onOutput` callback that throws
- **THEN** the outcome is `green`
