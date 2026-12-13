## MODIFIED Requirements

### Requirement: Agent session lifecycle
`AgentSessionPort` SHALL create a session (agent, model, effort, working directory, role, tool allowlist, optional excluded tools, skill paths, MCP servers, and an optional preamble that the agent receives ahead of the first Input of the session only, never on resume) returning the agent's own session id, resume a session from that id, set the effort for the next step, interrupt the running turn, close a session, and report its state (`idle`, `running` or `closed`). Failures SHALL use only `not-found`, `closed`, `unavailable` and `failed`. Each MCP server of a request SHALL carry a required `transport` discriminant and be either an HTTP server (`transport: "http"`, `name`, `url`, optional `headers`) or a stdio server (`transport: "stdio"`, `name`, `command`, `args`, `env`); a server without `transport` MUST NOT type-check.

#### Scenario: Session with stdio and HTTP MCP servers
- **WHEN** a session is created with a stdio MCP server `docs` (`command` `/usr/local/bin/docs-mcp`, `args` `["--ro"]`, `env` `{ DOCS_TOKEN: "t" }`) and an HTTP MCP server `sentry` with URL `https://mcp.sentry.dev/mcp`
- **THEN** the in-memory fake records both servers with their transport and fields unchanged, and the session is `idle`

#### Scenario: Excluded tools and preamble are recorded
- **WHEN** a session is created with excluded tools `["write"]` and preamble `P`, and an Input `i-1` is delivered
- **THEN** the in-memory fake records the excluded tools and reports that `i-1` was received with preamble `P`, and a second Input is received without it

#### Scenario: Interrupt ends the turn
- **WHEN** a running session is interrupted
- **THEN** subscribers receive `turn-ended` with reason `interrupted` and the state becomes `idle`

#### Scenario: Resume keeps the agent session
- **WHEN** a session is created, closed and resumed with its agent session id
- **THEN** the resumed session is `idle` and reports the same agent session id

#### Scenario: Unknown session is not found
- **WHEN** an Input is delivered to a session id that was never created
- **THEN** the result is an error with code `not-found`

#### Scenario: Close ends the session
- **WHEN** an idle session is closed
- **THEN** its state is `closed` and subscribers receive `exited`

#### Scenario: Effort can be set on an open session
- **WHEN** the effort of an idle session is set to `high`
- **THEN** the call succeeds, and it fails with `closed` after the session is closed

### Requirement: Agent session updates
Subscribers of a session SHALL receive its updates in order: `turn-started` (input ids), `message`, `tool-call`, `turn-ended` (reason `completed`, `interrupted` or `failed`, and the turn's `TokenUsage`), `warning`, `permission` (the tool title, the tool kind, the decision `allowed` or `denied` and the reason, never the tool arguments) and `exited`.

#### Scenario: Turn end carries usage
- **WHEN** a turn completes
- **THEN** its `turn-ended` update has reason `completed` and a `TokenUsage` value

#### Scenario: Permission update
- **WHEN** the in-memory fake emits a permission update for tool `Edit file` of kind `edit` denied with reason `outside-worktree`
- **THEN** subscribers receive a `permission` update with those values

### Requirement: Domain event catalog
The root entry SHALL define every domain event as `{ id, type, occurredAt, projectId, payload }` discriminated by `type`, export `DomainEvent` as the union of a closed catalog and `EVENT_TYPES` listing its types, and give each type the payload below. A change that needs another event MUST add it to this catalog and this requirement. The application, not an agent, SHALL set the identifiers and counts of `review.finished`, `unit.attempt-finished` and `decider.decided` from its own state; `review.finished` carries `unitId` only when the review was dispatched for one unit.

#### Scenario: Catalog is closed and complete
- **WHEN** `EVENT_TYPES` is read
- **THEN** it lists exactly these 38 types, with no duplicates: `project.added`, `shaping.opened`, `shaping.approved`, `change.created`, `change.started`, `change.paused`, `change.resumed`, `change.interrupted`, `change.phase-entered`, `change.abandoned`, `change.merged`, `change.priority-changed`, `change.dependencies-changed`, `change.phase-returned`, `change.session-replaced`, `change.step-recorded`, `request.opened`, `request.answered`, `verify.started`, `verify.output`, `verify.finished`, `input.queued`, `session.created`, `session.ended`, `pull-request.checks-changed`, `doc.version-created`, `project.settings-changed`, `review.finished`, `unit.attempt-finished`, `decider.decided`, `specs.exported`, `input.state-changed`, `message.routed`, `doc.delta-changed`, `doc.locks-changed`, `project.clone-progress`, `project.clone-finished`, `session.activity`

#### Scenario: Payloads carry their subjects
- **WHEN** the payload types are read
- **THEN** `project.added` has `repo`; `shaping.opened` has `shapingId`; `shaping.approved` has `shapingId` and `changeIds`; `change.created` has `changeId`, `name` and optional `shapingId`; `change.started`, `change.paused`, `change.resumed`, `change.interrupted` and `change.abandoned` have `changeId`; `change.phase-entered` has `changeId`, `phaseId` and `phaseKind`; `change.merged` has `changeId` and `sha`; `change.priority-changed` has `changeId` and `priority`; `change.dependencies-changed` has `changeId` and `dependsOn` (the full new list of change ids); `change.phase-returned` has `changeId`, `phaseId`, `phaseKind`, `iteration` (the iteration number of the phase entered again) and `reason`; `change.session-replaced` has `changeId` and `sessionId` (the new main session); `change.step-recorded` has `changeId` and `step` (`context-amended`, `session-opened`, `dependency-wait` or `stuck-raised`); `request.opened` has `requestId`, `kind` and optional `changeId` and `shapingId`; `request.answered` has `requestId` and `optionId`; `verify.started` has `runId`, `changeId` and optional `unitId`; `verify.output` has `runId`, `changeId` and `tail` (the current redacted output tail of a running Verify); `verify.finished` has `runId`, `changeId`, optional `unitId` and `outcome` (`green`, `red` or `cannot-run`); `input.queued` has `inputId` and `sessionId`; `session.created` has `sessionId`, `role`, `model` and `effort`; `session.ended` has `sessionId` and `reason` (`closed`, `exited` or `failed`); `session.activity` has `sessionId` and `version` (the session's activity version after the latest change); `pull-request.checks-changed` has `changeId`, `number` and `state` (`pending`, `success` or `failure`); `doc.version-created` has `docId` and `version`; `doc.delta-changed` has `changeId` and `itemIds` (the items whose delta operations changed); `doc.locks-changed` has `changeId`; `project.settings-changed` has `version` (the new project settings version) and `changed` (the names of the changed project settings, such as `mode` or `planGate`); `review.finished` has `changeId`, optional `unitId`, `phaseKind`, optional `persona`, `round` and `findings` (the number of findings recorded in the round); `unit.attempt-finished` has `changeId`, `unitId`, `round` (1 for the first attempt) and `outcome` (`green` or `red`); `decider.decided` has `decision` (`session`, `effort`, `build-mode` or `scoring`), `entry` (the answering decider entry, or `rules`) and `failedEntries` (the entries that failed before it, in order); `specs.exported` has `changeId` and `sha` (the export commit); `input.state-changed` has `inputId`, `sessionId` (the session the transition concerns) and `state` (`delivered`, `read`, `acknowledged`, `transferred` or `requeued`); `message.routed` has `messageId`, `decision` (`reply`, `command`, `attach` or `shape`) and optional `changeId` (only for `attach`); `project.clone-progress` has `repo`, `phase` (`counting`, `receiving` or `resolving`) and `percent` (an integer from 0 to 100) of a main clone in progress; `project.clone-finished` has `repo` and `outcome` (`succeeded`, `failed` or `cancelled`)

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

