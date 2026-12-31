# domain-contracts Specification

## Purpose

Defines `@livespec/contracts`, the shared contracts every workbench module builds on: the shared kernel types (branded ids, `Result` and domain errors, shared value types including the capability tags and operating traits), the infrastructure ports (`ForgePort`, `GitPort`, `VerifyPort`, `DeciderPort`, `AgentSessionPort`, `UsagePort`, `Clock`, `IdGenerator`, `EventBus`, `Logger`, `Tracer`) with the domain event catalog, an in-memory fake per port, and the contract test suites that the fakes and every real adapter must pass.

## Requirements

### Requirement: Contracts package
The repository SHALL contain the workspace package `@livespec/contracts` at `packages/contracts`, following the workspace package conventions, with five entry points: the root entry (kernel types, ports, event catalog), `@livespec/contracts/fakes` (in-memory fakes), `@livespec/contracts/testing` (contract suites), `@livespec/contracts/system` (standard-library `Clock`, `Timers` and `IdGenerator`, and the no-op `Logger` and `Tracer` used as production defaults) and `@livespec/contracts/app` (application helpers built on the ports).

#### Scenario: Entry points resolve
- **WHEN** a test file in another workspace imports from `@livespec/contracts`, `@livespec/contracts/fakes`, `@livespec/contracts/testing`, `@livespec/contracts/system` and `@livespec/contracts/app` and the repository is type-checked and tested
- **THEN** each import resolves and `task check` passes

### Requirement: No runtime dependency
`@livespec/contracts` MUST NOT declare any `dependencies`; it SHALL use only the Bun runtime and its standard library. Only modules under `testing/` and test files (`*.test.ts`) MAY import `bun:test`; no module reachable from the root, `fakes`, `system` or `app` entry MUST import it.

#### Scenario: No dependencies declared
- **WHEN** `packages/contracts/package.json` is read
- **THEN** it declares no `dependencies` entries

#### Scenario: Test runner stays out of production entries
- **WHEN** the modules reachable from the root, `fakes`, `system` and `app` entries are scanned
- **THEN** none imports `bun:test`

### Requirement: Infrastructure-free contracts
Modules of `@livespec/contracts` outside `system/`, `testing/` and test files (`*.test.ts`) SHALL import only other modules of the package. Non-test modules outside `system/` MUST NOT read the clock, generate random values or ids, or call Bun runtime APIs; time and ids reach them only through `Clock` and `IdGenerator`.

#### Scenario: Foreign import is rejected
- **WHEN** a module under `packages/contracts/src/ports` imports a package or a Node or Bun built-in and `task test:unit` runs
- **THEN** the repository guard test fails and names the file

#### Scenario: Ambient time or randomness is rejected
- **WHEN** a non-test module outside `system/` calls `Date.now()`, `new Date()` without arguments, `Math.random()`, `crypto.randomUUID()` or a `Bun.` API and `task test:unit` runs
- **THEN** the repository guard test fails and names the file

### Requirement: Result values
The package SHALL provide `Result<T, E>`, a union of `{ ok: true, value }` and `{ ok: false, error }`, with constructors `ok` and `err`, and `DomainError<C>`, a plain value `{ code, message, details? }` built with `domainError`. Every port operation whose failure a valid caller can cause MUST resolve to a `Result` with a closed union of error codes instead of throwing.

#### Scenario: Success and failure are distinguishable
- **WHEN** `ok(5)` and `err(domainError("not-found", "missing"))` are created
- **THEN** the first has `ok` true and `value` 5, and the second has `ok` false and an error with code `not-found` and message `missing`

#### Scenario: Port failures are values
- **WHEN** any fake is asked for an item that does not exist
- **THEN** the returned promise resolves to a `Result` with `ok` false and does not reject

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

### Requirement: Shared value types
The package SHALL export each shared value set (phase kinds, change statuses, unit statuses, priorities, request kinds, session roles, difficulties, build modes, project modes, model tiers, efforts) as a readonly array in the order below, with a union type derived from it, and a guard `isOneOf(values, input)` that narrows an unknown input to that union.

#### Scenario: Unordered sets hold the approved values
- **WHEN** the value sets are read
- **THEN** `PHASE_KINDS` is `specify, plan, build, review, ship`; `UNIT_STATUSES` is `blocked, ready, running, stuck, done, reopened`; `REQUEST_KINDS` is `shaping-review, define-gate, plan-gate, question, stuck, amendment, new-dependency, scope-decision, ship-gate`; `SESSION_ROLES` is `orchestrator, shaping, main, scout, implementer, reviewer, verifier`; `DIFFICULTIES` is `low, medium, high`; `BUILD_MODES` is `inline, subagent`; `PROJECT_MODES` is `budget, standard, premium`

#### Scenario: Ordered sets keep their order
- **WHEN** `MODEL_TIERS`, `EFFORTS` and `PRIORITIES` are read
- **THEN** they equal `["basic", "broad", "deep", "frontier"]`, `["low", "medium", "high", "xhigh", "max"]` and `["urgent", "high", "normal", "low"]`

#### Scenario: Change statuses follow the precedence
- **WHEN** `CHANGE_STATUSES` is read
- **THEN** it equals `["waiting-for-you", "blocked", "paused", "running", "waiting-external", "queued", "ready", "done", "abandoned"]`: open statuses in precedence order, then the closed ones

#### Scenario: Guard accepts members only
- **WHEN** `isOneOf(EFFORTS, "xhigh")` and `isOneOf(EFFORTS, "extreme")` are called
- **THEN** the first returns true and the second returns false

### Requirement: Capability tags and operating traits
The package SHALL export `CAPABILITY_TAGS` as exactly the 14 approved tags in this order: `investigation`, `specification`, `planning`, `writing`, `verification`, `backend`, `frontend`, `data`, `infrastructure`, `testing`, `debugging`, `code-review`, `security-review`, `ui-design`; and `OPERATING_TRAITS` as exactly `long-context`, `tool-reliability`, `instruction-following`, `speed`. A tag need SHALL pair a tag or trait with a weight `core` (1.0) or `useful` (0.5).

#### Scenario: Tags match the approved list
- **WHEN** `CAPABILITY_TAGS` is read
- **THEN** it equals the 14 approved tags in the approved order, with no duplicates

#### Scenario: Traits match the approved list
- **WHEN** `OPERATING_TRAITS` is read
- **THEN** it equals `["long-context", "tool-reliability", "instruction-following", "speed"]`

#### Scenario: Superseded tags are absent
- **WHEN** `CAPABILITY_TAGS` is searched for `routing`, `api-design`, `refactoring` or `technical-writing`
- **THEN** none is present

#### Scenario: Need weights
- **WHEN** `NEED_WEIGHTS` is read
- **THEN** `core` is 1 and `useful` is 0.5

### Requirement: Shared records
The package SHALL provide `TokenUsage` (non-negative integer counts of `input`, `output`, `cacheRead` and `cacheWrite` tokens) with `addUsage` summing two usages field by field, `RepoRef` (`host`, `owner`, `name`), and `ModelRef` (`agentId`, `modelId`) with `sameModel` comparing both fields.

#### Scenario: Usage adds field by field
- **WHEN** `addUsage` sums `{ input: 1, output: 2, cacheRead: 3, cacheWrite: 4 }` and `{ input: 10, output: 20, cacheRead: 30, cacheWrite: 40 }`
- **THEN** the result is `{ input: 11, output: 22, cacheRead: 33, cacheWrite: 44 }`

#### Scenario: Model references compare by value
- **WHEN** two `ModelRef` values with the same agent id and model id are compared with `sameModel`
- **THEN** it returns true, and it returns false when either field differs

### Requirement: Port contract suites
For every port the `testing` entry SHALL export `describe<Port>Contract(label, setup)`, which registers `bun:test` cases for the port's behaviour; `setup` returns a fresh subject for each test: the port plus the fixtures a real adapter must also supply. Every fake SHALL pass its port's suite in `task test:unit`, and a suite MUST test only behaviour a real adapter can also reproduce.

#### Scenario: Every port has a suite run against its fake
- **WHEN** `task test:unit` runs
- **THEN** the contract suites of `ForgePort`, `GitPort`, `VerifyPort`, `DeciderPort`, `AgentSessionPort`, `UsagePort`, `Clock`, `Timers`, `IdGenerator`, `EventBus`, `Logger` and `Tracer` each run against the matching fake and pass

#### Scenario: Subjects carry adapter fixtures
- **WHEN** the subject types of the suites are read
- **THEN** they require a seeded forge repository with a head branch, a git remote with credentials, commands with known exit codes and durations, a scripted decider backend, a way to finish a running agent turn, and a way to bring an armed timer due

#### Scenario: A broken fake fails its suite
- **WHEN** a fake is changed so that one contract behaviour no longer holds and `task test:unit` runs
- **THEN** the suite reports a failing test named after that behaviour

#### Scenario: Timers suite runs against the system adapter
- **WHEN** `task test:unit` runs
- **THEN** the `Timers` contract suite also runs against `systemTimers` and passes

### Requirement: Clock port
`Clock` SHALL expose `now()` returning the current instant as a new `Date`. The `system` entry SHALL provide `systemClock`, and the `fakes` entry SHALL provide `ManualClock`, which starts at a given instant, returns it until moved, and moves only through `set` or `advance(ms)`.

#### Scenario: Time does not go backwards
- **WHEN** a clock's `now()` is read twice in a row
- **THEN** the second instant is not earlier than the first

#### Scenario: Returned dates are independent
- **WHEN** the date returned by `now()` is mutated
- **THEN** the next call to `now()` is unaffected

#### Scenario: Manual clock moves only when told
- **WHEN** a `ManualClock` started at `2026-01-01T00:00:00Z` is read, advanced by 1500 ms and read again
- **THEN** the first read is `2026-01-01T00:00:00.000Z` and the second is `2026-01-01T00:00:01.500Z`

### Requirement: Timers port
`Timers` SHALL expose `setTimeout(fn, ms)`, which arms a timer and returns an opaque `TimerHandle`, and `clearTimeout(handle)`, which disarms it. An armed timer MUST run its function at most once, and a cleared timer MUST NOT run it; clearing `undefined` or a handle whose timer already ran or was cleared MUST do nothing. The `system` entry SHALL provide `systemTimers`, backed by the runtime's timers.

#### Scenario: A timer runs once
- **WHEN** a timer is armed and comes due
- **THEN** its function runs exactly once

#### Scenario: A cleared timer never runs
- **WHEN** a timer is armed and then cleared before it comes due
- **THEN** its function never runs

#### Scenario: Clearing nothing is harmless
- **WHEN** `clearTimeout` is called with `undefined`, and with the handle of a timer that already ran
- **THEN** neither call throws, and no other armed timer is affected

### Requirement: Manual timers fake
The `fakes` entry SHALL provide `ManualTimers`, a `Timers` that MUST run no timer until told. It SHALL report how many armed timers are pending, and on request run every pending timer in the order they were armed and return how many ran.

#### Scenario: Manual timers run only when told
- **WHEN** a `ManualTimers` arms timers `a` and `b` with 10_000 ms and 5 ms, clears none, and is asked to run its pending timers
- **THEN** it reports 2 pending before the request, runs `a` then `b`, returns 2, and reports 0 pending after

### Requirement: IdGenerator port
`IdGenerator` SHALL expose `next(kind)` returning a new identifier of that kind that `parseId` accepts and that no earlier call of the same generator returned. The `system` entry SHALL provide a generator of time-ordered UUIDs (UUID version 7, in their canonical lowercase form, so all have the same length): each system id MUST compare greater, by code point, than every system id minted earlier in the same process, also within one millisecond, so that an order by time then id follows creation order. The `fakes` entry SHALL provide `SequentialIdGenerator`, which returns `<kind>-1`, `<kind>-2`, … counted per kind.

#### Scenario: Ids are unique and valid
- **WHEN** 1000 ids of the same kind are generated
- **THEN** all are distinct and each is accepted by `parseId` for that kind

#### Scenario: System ids follow creation order
- **WHEN** the system generator returns 1000 ids of mixed kinds in one burst
- **THEN** each id compares greater, by code point, than the one returned before it

#### Scenario: Sequential ids are predictable
- **WHEN** a new `SequentialIdGenerator` generates two change ids and one unit id
- **THEN** they are `change-1`, `change-2` and `unit-1`

### Requirement: Domain event catalog
The root entry SHALL define every domain event as `{ id, type, occurredAt, projectId, payload }` discriminated by `type`, export `DomainEvent` as the union of a closed catalog and `EVENT_TYPES` listing its types, and give each type the payload below. A change that needs another event MUST add it to this catalog and this requirement. The application, not an agent, SHALL set the identifiers and counts of `review.finished`, `unit.attempt-finished` and `decider.decided` from its own state; `review.finished` carries `unitId` only when the review was dispatched for one unit.

#### Scenario: Catalog is closed and complete
- **WHEN** `EVENT_TYPES` is read
- **THEN** it lists exactly these 53 types, with no duplicates: `project.added`, `shaping.opened`, `shaping.approved`, `shaping.activated`, `shaping.declined`, `shaping.step-recorded`, `change.created`, `change.started`, `change.paused`, `change.resumed`, `change.interrupted`, `change.phase-entered`, `change.abandoned`, `change.merged`, `change.priority-changed`, `change.dependencies-changed`, `change.phase-returned`, `change.session-replaced`, `change.step-recorded`, `request.opened`, `request.answered`, `request.revised`, `request.changes-requested`, `request.withdrawn`, `verify.started`, `verify.output`, `verify.finished`, `input.queued`, `session.created`, `session.ended`, `pull-request.checks-changed`, `doc.version-created`, `project.settings-changed`, `review.finished`, `unit.attempt-finished`, `decider.decided`, `specs.exported`, `input.state-changed`, `message.routed`, `doc.delta-changed`, `doc.locks-changed`, `project.clone-progress`, `project.clone-finished`, `session.activity`, `project.removed`, `units.changed`, `chat.message-posted`, `reviews.changed`, `scouts.changed`, `session.state-changed`, `forge-item.changed`, `shipment.changed`, `request.message-posted`

#### Scenario: Payloads carry their subjects
- **WHEN** the payload types are read
- **THEN** `project.added` has `repo`; `shaping.opened` has `shapingId`; `shaping.approved` has `shapingId` and `changeIds`; `shaping.activated` and `shaping.declined` have `shapingId`; `shaping.step-recorded` has `shapingId` and `step` (`sources-added`, `related-issues-recorded`, `findings-recorded`, `brief-submitted`, `changes-requested` or `progress`); `change.created` has `changeId`, `name` and optional `shapingId`; `change.started`, `change.paused`, `change.resumed`, `change.interrupted` and `change.abandoned` have `changeId`; `change.phase-entered` has `changeId`, `phaseId` and `phaseKind`; `change.merged` has `changeId` and `sha`; `change.priority-changed` has `changeId` and `priority`; `change.dependencies-changed` has `changeId` and `dependsOn` (the full new list of change ids); `change.phase-returned` has `changeId`, `phaseId`, `phaseKind`, `iteration` (the iteration number of the phase entered again) and `reason`; `change.session-replaced` has `changeId` and `sessionId` (the new main session); `change.step-recorded` has `changeId` and `step` (`context-amended`, `session-opened`, `dependency-wait`, `stuck-raised`, `document-written` or `progress`); `request.opened` has `requestId`, `kind` and optional `changeId` and `shapingId`; `request.answered` has `requestId` and `optionId`; `request.revised` has `requestId`, `round` and `revision`; `request.changes-requested` has `requestId` and `round`; `request.withdrawn` has `requestId`; `verify.started` has `runId`, `changeId` and optional `unitId`; `verify.output` has `runId`, `changeId` and `tail` (the current redacted output tail of a running Verify); `verify.finished` has `runId`, `changeId`, optional `unitId` and `outcome` (`green`, `red` or `cannot-run`); `input.queued` has `inputId` and `sessionId`; `session.created` has `sessionId`, `role`, `model` and `effort`; `session.ended` has `sessionId` and `reason` (`closed`, `exited` or `failed`); `session.activity` has `sessionId` and `version` (the session's activity version after the latest change); `pull-request.checks-changed` has `changeId`, `number` and `state` (`none`, `pending`, `success` or `failure`); `doc.version-created` has `docId` and `version`; `doc.delta-changed` has `changeId` and `itemIds` (the items whose delta operations changed); `doc.locks-changed` has `changeId`; `project.settings-changed` has `version` (the new project settings version) and `changed` (the names of the changed project settings, such as `mode` or `planGate`); `review.finished` has `changeId`, optional `unitId`, `phaseKind`, optional `persona`, `round` and `findings` (the number of findings recorded in the round); `unit.attempt-finished` has `changeId`, `unitId`, `round` (1 for the first attempt) and `outcome` (`green` or `red`); `decider.decided` has `decision` (`session`, `effort`, `build-mode` or `scoring`), `entry` (the answering decider entry, or `rules`), `failedEntries` (the entries that failed before it, in order) and optional `tier` (`requested` and `used`, present only when a session decision moved to another tier); `specs.exported` has `changeId` and `sha` (the export commit); `input.state-changed` has `inputId`, `sessionId` (the session the transition concerns) and `state` (`delivered`, `read`, `acknowledged`, `transferred` or `requeued`); `message.routed` has `messageId`, `decision` (`reply`, `command`, `attach` or `shape`) and optional `changeId` (only for `attach`); `project.clone-progress` has `repo`, `phase` (`counting`, `receiving` or `resolving`) and `percent` (an integer from 0 to 100) of a main clone in progress; `project.clone-finished` has `repo` and `outcome` (`succeeded`, `failed` or `cancelled`); `project.removed` has `repo`; `units.changed` has `changeId` and `version` (the change's unit plan version after the write); `chat.message-posted` has `messageId` and `author` (`user` or `orchestrator`); `reviews.changed` has `changeId` and `version` (the change's review version after the write); `scouts.changed` has `surveyId` (a session id) and `version` (the survey's version after the write); `session.state-changed` has `sessionId`, `state` (`pending`, `starting`, `idle`, `running`, `resting`, `closed` or `failed`) and exactly one of `changeId` and `shapingId`; `forge-item.changed` has `kind` (`issue` or `pull-request`), `number` and `version` (the version of the stored copy after the write); `shipment.changed` has `changeId` and `version` (the shipment's version after the write); `request.message-posted` has `requestId` and `author` (`user` or `agent`)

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

#### Scenario: Shipment changed event
- **WHEN** a `shipment.changed` event is sampled
- **THEN** it has `changeId` and `version` and type-checks as a `DomainEvent`

#### Scenario: Request message event
- **WHEN** a `request.message-posted` event is sampled for an agent's reply
- **THEN** it has `requestId` and `author` `agent`, holds no message text, and type-checks as a `DomainEvent`

### Requirement: EventBus delivery
`EventBus` SHALL expose `subscribe(type | "*", handler)`, returning a function that removes the subscription, and `publish(events)`, which accepts domain events and app events in one list and delivers them in array order to every matching handler in subscription order, awaiting each handler before the next. A handler subscribed to a domain event type or an app event type SHALL receive only events of that type. A handler subscribed to `"*"` SHALL receive every domain event and MUST NOT receive app events. The fake `InMemoryEventBus` SHALL also record every published event, domain or app, in order. The `system` entry SHALL provide `createEventBus()`, an in-process bus with the same delivery and failure behaviour that does not retain published events, and it SHALL pass the `EventBus` contract suite. The suite SHALL cover app events as well as domain events.

#### Scenario: Delivery follows order
- **WHEN** handlers A and B subscribe to `change.started` in that order and two `change.started` events are published together
- **THEN** the calls are A(event 1), B(event 1), A(event 2), B(event 2)

#### Scenario: Type filter and wildcard
- **WHEN** one handler subscribes to `change.started`, another to `"*"`, and a `change.paused` event is published
- **THEN** only the wildcard handler receives it

#### Scenario: Unsubscribed handler receives nothing
- **WHEN** a handler's unsubscribe function is called before an event is published
- **THEN** the handler is not called

#### Scenario: App event reaches subscribers of its type
- **WHEN** one handler subscribes to `pools.changed`, another to `forge.connection-changed`, another to `"*"`, and a `pools.changed` app event is published
- **THEN** only the `pools.changed` handler receives it

#### Scenario: Mixed events keep array order
- **WHEN** a handler subscribes to `change.started` and to `app.settings-changed`, and a list of a `change.started` event, an `app.settings-changed` event and a second `change.started` event is published
- **THEN** the handler is called with the three events in that order

#### Scenario: Failing app handler is isolated
- **WHEN** the first of two handlers subscribed to `forge.connection-changed` throws on an app event
- **THEN** the second handler still receives it and `publish` resolves with one failure naming that event id

#### Scenario: Fake records app events
- **WHEN** a domain event and then an app event are published on `InMemoryEventBus`
- **THEN** its record lists both, in that order

#### Scenario: System bus passes the contract suite
- **WHEN** `task test:unit` runs
- **THEN** the `EventBus` contract suite, including its app event cases, runs against the bus returned by `createEventBus()` and against `InMemoryEventBus`, and passes

### Requirement: EventBus handler failures
A handler that throws or rejects MUST NOT stop delivery to other handlers or of later events. `publish` SHALL resolve with the number of handler calls that completed without error and one failure entry (event id and error) per failed call.

#### Scenario: Failing handler is isolated
- **WHEN** the first of two handlers throws on an event
- **THEN** the second handler still receives it and `publish` resolves with one failure naming that event id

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

### Requirement: ForgePort pull requests
`ForgePort` SHALL create, update, get (with its comments) and close a pull request; get the check summary of its head (`none`, `pending`, `success` or `failure`, with each check); squash-merge it only when its head is the expected head sha, returning the merge commit sha; and delete a branch of the repository, where deleting a branch that does not exist SHALL succeed. A merged pull request SHALL read with its merge commit sha, and any other MUST read without one. The head of a merged pull request SHALL be the branch name and the head sha it was merged with, also after the branch moved or was deleted. When the forge does not show the merged head, the read MUST fail with `unavailable`, and the error's details SHALL hold the branch name as `head`, and `fromFork: true` for a fork. A pull request whose head branch is not in the repository itself, a deleted fork included, SHALL read with `fromFork: true`, and any other MUST read without that mark. Each check SHALL have its name, its state, optionally its URL, and `required: true` when the forge requires it to merge into the pull request's base branch. A required check that has not reported SHALL be listed as `pending` and MUST count in the summary's state. When the forge does not show which checks are required, no check MUST be marked.

#### Scenario: Pull request lifecycle
- **WHEN** a pull request is created from the fixture head branch to the base branch, its title is updated, and it is read
- **THEN** it is open and shows the new title, its head and base branches and its head commit sha

#### Scenario: Pull request without checks
- **WHEN** the check summary of a pull request whose head has no checks is read
- **THEN** its state is `none` and it lists no checks

#### Scenario: Squash merge requires the expected head
- **WHEN** a pull request is squash-merged with an expected head sha that is not its head
- **THEN** the result is an error with code `conflict` and the pull request stays open

#### Scenario: Squash merge closes the pull request
- **WHEN** an open pull request is squash-merged with its current head sha
- **THEN** the result carries the merge commit sha and reading the pull request reports `merged` with the same sha

#### Scenario: Branch moved after the merge
- **WHEN** a pull request is merged at `c1`, commit `c2` is pushed to its branch, and the branch is then deleted
- **THEN** after each of the two steps the pull request reads with the name of its branch and head sha `c1`

#### Scenario: Merged pull request cannot merge again
- **WHEN** a merged pull request is squash-merged again
- **THEN** the result is an error with code `conflict`

#### Scenario: Closed pull request
- **WHEN** an open pull request is closed and read
- **THEN** it reports `closed`

#### Scenario: Deleted branch
- **WHEN** the fixture head branch is deleted twice and a pull request from it is then created
- **THEN** both deletions succeed and the creation fails

#### Scenario: Pull request from a fork
- **WHEN** the forge fake holds one pull request from branch `x` of the repository and one from branch `x` of a fork
- **THEN** only the second reads with `fromFork: true`

#### Scenario: Required check that has not reported
- **WHEN** the forge fake requires checks `ci-ok` and `e2e` and holds one successful run `ci-ok` and one successful run `lint`
- **THEN** the summary is `pending` and lists `ci-ok` as `success` and required, `lint` as `success` without the mark, and `e2e` as `pending` and required

### Requirement: Forge marker line
A `ForgePort` adapter SHALL be constructed with the application's marker line and MUST store every body it writes (issue, comment, pull request) as the marker line, a blank line, then the given body.

#### Scenario: Issue body carries the marker
- **WHEN** an issue is created with body `B` and read
- **THEN** its body is the marker line, a blank line and `B`

#### Scenario: Comment carries the marker
- **WHEN** a comment with body `C` is added to an issue and the issue is read
- **THEN** its last comment's body is the marker line, a blank line and `C`

#### Scenario: Pull request body carries the marker
- **WHEN** a pull request is created with body `P`, read, then updated with body `Q` and read again
- **THEN** its body is first the marker line, a blank line and `P`, then the marker line, a blank line and `Q`

#### Scenario: Pull request comment carries the marker
- **WHEN** a comment with body `C` is added to a pull request and the pull request is read
- **THEN** its last comment's body is the marker line, a blank line and `C`

### Requirement: Forge failures
`ForgePort` failures SHALL use only the codes `not-found`, `unauthorized`, `conflict`, `invalid`, `rate-limited` and `unavailable`.

#### Scenario: Unknown issue is not found
- **WHEN** an issue number that does not exist is read
- **THEN** the result is an error with code `not-found`

### Requirement: GitPort repositories and worktrees
`GitPort` SHALL clone a URL into a directory, optionally reporting progress and accepting cancellation (`clone(url, dir, auth?, { signal?, onProgress? })`: `onProgress` receives the clone phase (`counting`, `receiving` or `resolving`) and an integer percent from 0 to 100, never decreasing within a phase, and a successful clone that was given `onProgress` ends with `resolving` at 100; an aborted `signal` stops the clone, leaves no directory the call created and returns `failed` with `details.cancelled` set to `true`), read and set a repository config value, append patterns to the local exclude file without repeating a pattern already listed, fetch from `origin`, add a worktree on a new branch cut from a ref, list worktrees, remove a worktree, refusing a dirty one unless forced, and delete a local branch whether or not it is merged, refusing a branch checked out in a worktree. Credentials SHALL be passed per call and MUST NOT be persisted in the repository config. The contract suite's subject SHALL provide a required `readExcludes(repoDir)` fixture hook returning the exclude file's patterns, implemented by every subject of `describeGitContract`.

#### Scenario: Clone checks out the default branch
- **WHEN** the fixture remote is cloned into an empty directory
- **THEN** the clone's status is clean on branch `main` at the remote's head, and its `remote.origin.url` contains no credentials

#### Scenario: Clone reports progress
- **WHEN** the fixture remote is cloned with an `onProgress` callback
- **THEN** the callback receives only integer percents from 0 to 100 and known phases, and the last report is `resolving` at 100

#### Scenario: Clone is cancelled
- **WHEN** a clone starts with an `AbortSignal` that is aborted before or during the clone
- **THEN** the result is an error with code `failed` whose `details.cancelled` is `true`, and the target directory does not exist when the call created it

#### Scenario: Config value round-trips
- **WHEN** `remote.origin.pushurl` is set to `disabled://agents-cannot-push` and read back
- **THEN** the read value is `disabled://agents-cannot-push`

#### Scenario: Exclude patterns are kept
- **WHEN** the pattern `.pi/skills/` is appended to the local exclude file and a file under `.pi/skills/` is written
- **THEN** the status stays clean

#### Scenario: Fetch sees new remote commits
- **WHEN** a branch is pushed to the fixture remote from a second clone and the first clone fetches
- **THEN** the first clone resolves `origin/<branch>` to the pushed commit

#### Scenario: Worktree on a new branch
- **WHEN** a worktree is added at a new path on branch `livespec/x` from `main`
- **THEN** it is listed with that path and branch, and its status is clean at the head of `main`

#### Scenario: Existing branch or path is refused
- **WHEN** a worktree is added on a branch or at a path that already exists
- **THEN** the result is an error with code `exists`

#### Scenario: Removing a dirty worktree needs force
- **WHEN** a worktree with uncommitted changes is removed without `force`, then with `force`
- **THEN** the first is an error with code `dirty` and the second removes it from the worktree list

#### Scenario: Exclude patterns are not repeated
- **WHEN** the pattern `.pi/skills/` is appended to the local exclude file twice
- **THEN** the fixture's reading of the exclude file lists it once

#### Scenario: Unmerged branch is deleted
- **WHEN** a commit is made on branch `livespec/x` in a worktree, the worktree is removed and branch `livespec/x` is deleted
- **THEN** the deletion succeeds and resolving `livespec/x` is an error with code `not-found`

#### Scenario: Checked-out or unknown branch is not deleted
- **WHEN** a branch checked out in a worktree is deleted, then a branch that does not exist is deleted
- **THEN** the first is an error with code `failed` leaving the branch in place, and the second is an error with code `not-found`

### Requirement: GitPort commits and history
`GitPort` SHALL report the status of a working directory (branch, head sha, clean or not, changed paths, and a mark when a submodule is initialised in it), commit every change with a message and trailers, read a commit (sha, message, trailers, parents), list the paths a commit changed against its first parent (every path of a commit without a parent; a renamed file as both its old and its new path), resolve a ref to a sha, test whether one commit is an ancestor of another, test whether a merge commit holds the work of a head however it was merged (merge commit, squash, rebase or fast-forward; `not-found` when one of the two is unknown), give the best common ancestor of two commits (`not-found` when they have none), and give the size of the diff between two commits: the number of changed files, a rename counting as two, and the number of added plus deleted lines, a binary file counting no line.

#### Scenario: Commit records message and trailers
- **WHEN** a file is written in a worktree and committed with message `M` and trailer `Livespec-Unit: c/u`
- **THEN** the status is clean, and the new head has message `M`, the trailer `Livespec-Unit` with value `c/u`, and the previous head as its only parent

#### Scenario: Nothing to commit
- **WHEN** a clean worktree is committed
- **THEN** the result is an error with code `nothing-to-commit`

#### Scenario: Dirty status lists changed paths
- **WHEN** a file `a.txt` is written in a clean worktree
- **THEN** the status is not clean and its changed paths contain `a.txt`

#### Scenario: Ancestry is reported
- **WHEN** a commit is made on a branch
- **THEN** the previous head is an ancestor of the new head and the new head is not an ancestor of the previous head

#### Scenario: Merge base after a merge
- **WHEN** branch `x` was cut from `main` at `m1`, `main` moved to `m2` and was merged into `x`, and the merge base of `main` and `x` is asked
- **THEN** it is `m2`

#### Scenario: Diff size
- **WHEN** a commit adds a file of 3 lines and changes one line of another file, and the diff from its parent is measured
- **THEN** it has 2 files and 5 lines

#### Scenario: Diff of a commit with itself
- **WHEN** the diff from a commit to itself is measured
- **THEN** it has 0 files and 0 lines

#### Scenario: Work of a merged head
- **WHEN** a branch with commits `c1` and `c2` is merged into `main` by a merge commit, a squash, a rebase and a fast-forward, `main` having moved on before all but the last, and `c3` is then committed to the branch
- **THEN** each merge commit holds the work of `c2` and does not hold that of `c3`, also when `main` changed lines next to those of the branch

#### Scenario: Status with an initialised submodule
- **WHEN** the status of a clean worktree is read before and after its submodule is initialised
- **THEN** only the second has `hasSubmodules: true`

#### Scenario: Paths of a commit
- **WHEN** a commit changes `a.txt`, removes `b.txt` and renames `c.txt` to `specs/c.txt`
- **THEN** its changed paths are `a.txt`, `b.txt`, `c.txt` and `specs/c.txt`

### Requirement: GitPort merges and pushes
`GitPort` SHALL merge a ref into the current branch with a merge commit, leaving the worktree unchanged on conflict; fast-forward the current branch to a ref, refusing when it has diverged; and push a branch to an explicit URL, refusing a non-fast-forward update.

#### Scenario: Clean merge creates a merge commit
- **WHEN** two branches cut from the same commit change different files and one is merged into the other
- **THEN** the result carries a commit whose parents are both branch heads and the merged branch contains both files

#### Scenario: Conflicting merge is reported
- **WHEN** two branches change the same file to different contents and one is merged into the other
- **THEN** the result is an error with code `conflict` naming that file, and the target worktree's head and files are unchanged and its status is clean

#### Scenario: Fast-forward succeeds or refuses
- **WHEN** `main` is fast-forwarded to a branch that descends from it, and then to a branch that has diverged
- **THEN** the first moves `main` to that branch's head and the second is an error with code `not-fast-forward` leaving `main` unchanged

#### Scenario: Push publishes a branch
- **WHEN** a new commit on branch `livespec/x` is pushed to the fixture remote URL with the fixture credentials, and the remote is cloned again
- **THEN** the new clone resolves `origin/livespec/x` to that commit

#### Scenario: Non-fast-forward push is rejected
- **WHEN** a branch whose history diverged from the remote branch of the same name is pushed
- **THEN** the result is an error with code `rejected` and the remote branch is unchanged

### Requirement: Git failures
`GitPort` failures SHALL use only the codes `not-found`, `exists`, `dirty`, `conflict`, `not-fast-forward`, `rejected`, `nothing-to-commit`, `unauthorized` and `failed`.

#### Scenario: Unknown ref is not found
- **WHEN** a ref that does not exist is resolved
- **THEN** the result is an error with code `not-found`

### Requirement: Verify outcomes
`VerifyPort.run` SHALL run a shell command line in a directory with a timeout, secrets and an optional abort signal, and MUST resolve, never reject, with one outcome: `green` (exit code 0), `red` (any other exit, including termination by a signal the port did not send), or `cannot-run` with reason `not-found` (the shell's exit code 127), `timeout`, `cancelled`, `no-directory` or `spawn-error`. A command that cannot run MUST never be `red`.

#### Scenario: Exit zero is green
- **WHEN** the fixture's passing command runs
- **THEN** the outcome is `green` with exit code 0

#### Scenario: Non-zero exit is red
- **WHEN** the fixture's command that exits with code 3 runs
- **THEN** the outcome is `red` with exit code 3

#### Scenario: Missing command cannot run
- **WHEN** a command that does not exist runs
- **THEN** the outcome is `cannot-run` with reason `not-found`

#### Scenario: Timeout cannot run
- **WHEN** the fixture's slow command runs with a timeout shorter than its duration
- **THEN** the outcome is `cannot-run` with reason `timeout`

#### Scenario: Cancellation cannot run
- **WHEN** the abort signal fires while the slow command runs
- **THEN** the outcome is `cannot-run` with reason `cancelled`

#### Scenario: Missing directory cannot run
- **WHEN** a command runs in a directory that does not exist
- **THEN** the outcome is `cannot-run` with reason `no-directory`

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

### Requirement: Decider decisions
`DeciderPort` SHALL offer four decisions, each identified by a request id: a session decision answered with a candidate model, an effort and a reason, and, when the decider gives them, an answered tier (`tier`) and a probability from 0 to 1 for each offered tier (`tierProbabilities`, keyed by tier), for each candidate (`modelProbabilities`, in candidate order) and for each offered effort (`effortProbabilities`), and a risk probability from 0 to 1 per risk question (`riskProbabilities`, with optional `irreversible` and `security`); a session request SHALL carry its offered tiers and SHALL accept an optional work brief (a structured object) and optional work facts (difficulty, files, fix round, persona, risk, priority), which the decider reads as context only; an effort decision for a running session, answered with an effort, a reason and, when the decider gives one, a probability from 0 to 1 for each offered effort (`probabilities`) and a risk probability from 0 to 1 per risk question (`riskProbabilities`, as on a session decision); a build-mode decision for a unit; and a model scoring answered with a tier, a score from 0 to 1 per capability tag and trait, the `effort-change-breaks-cache` trait (true, false, or absent when the decider gives no opinion) and a reason.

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

#### Scenario: Session answer carries risk probabilities
- **WHEN** the backend answers a session request with `riskProbabilities` irreversible 0.8, and another answer without them
- **THEN** the first result is `ok` with irreversible 0.8, and the second is `ok` without risk probabilities

#### Scenario: Fake returns the risk probabilities
- **WHEN** the scripted decider is arranged with a session answer carrying `riskProbabilities` and is asked for that session
- **THEN** the result holds the same risk probabilities, as a copy that does not share the arranged object

#### Scenario: Fake keeps the brief of a session request
- **WHEN** the scripted decider is asked for a session with a work brief and work facts
- **THEN** the request it recorded holds the same brief and facts

#### Scenario: Effort answer carries risk probabilities
- **WHEN** the backend answers an effort request with `riskProbabilities` security 0.9, and another answer without them
- **THEN** the first result is `ok` with security 0.9, and the second is `ok` without risk probabilities

#### Scenario: Fake returns the risk probabilities of an effort answer
- **WHEN** the scripted decider is arranged with an effort answer carrying `riskProbabilities` and is asked for that effort
- **THEN** the result holds the same risk probabilities, as a copy that does not share the arranged object

### Requirement: Decider answer validation
A successful decision MUST name only a candidate and an effort that its request offered, and a scoring MUST score every tag and trait within 0 to 1; any other answer MUST be returned as an error with code `invalid-answer`. When an effort answer carries `probabilities`, its keys MUST be exactly the offered efforts and each value MUST be a finite number from 0 to 1; otherwise the answer is invalid. When an effort answer carries `riskProbabilities`, the rule for those of a session answer below SHALL apply. A session answer MUST name a model and an effort. When a session answer carries `tier` it MUST be an offered tier; when it carries `tierProbabilities` their keys MUST be exactly the offered tiers, `modelProbabilities` MUST hold one value per candidate, and `effortProbabilities` keys MUST be exactly the offered efforts, each value a finite number from 0 to 1; when it carries `riskProbabilities`, their keys MUST be among `irreversible` and `security`, each value a finite number from 0 to 1; otherwise the answer is invalid. `DeciderPort` failures SHALL use only the codes `timeout`, `unavailable` and `invalid-answer`.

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
- **WHEN** the backend answers a session request with an answered tier or tier probabilities naming a tier that was not offered, model probabilities with fewer values than candidates, no effort, or a risk probability above 1 or under an unknown key
- **THEN** the result is an error with code `invalid-answer`

#### Scenario: Invalid effort risk probabilities are invalid
- **WHEN** the backend answers an effort request with a risk probability above 1, one under an unknown key, or `riskProbabilities` that is not an object
- **THEN** the result is an error with code `invalid-answer`

### Requirement: Agent session lifecycle
`AgentSessionPort` SHALL create a session (agent, model, effort, working directory, role, tool allowlist, optional excluded tools, skill paths, MCP servers, an optional confinement of locked paths, writable folders, writable files, scratch folder and temporary folder, and an optional preamble that the agent receives ahead of the first Input of the session only, never on resume) returning the agent's own session id, resume a session from that id, set the effort for the next step, interrupt the running turn, close a session, and report its state (`idle`, `running` or `closed`). Closing a session that is still being created or resumed SHALL succeed and make that call fail with `closed`, with no agent session left open. Failures SHALL use only `not-found`, `closed`, `unavailable` and `failed`. Each MCP server of a request SHALL carry a required `transport` discriminant and be either an HTTP server (`transport: "http"`, `name`, `url`, optional `headers`) or a stdio server (`transport: "stdio"`, `name`, `command`, `args`, `env`); a server without `transport` MUST NOT type-check.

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

#### Scenario: Close while the session is being created
- **WHEN** a session is closed while its creation has not been answered
- **THEN** the close succeeds, the creation fails with `closed`, and no session is open under that id

#### Scenario: Confinement is recorded
- **WHEN** a `scout` session is created with locked paths `["/p"]`, writable folders `["/p/app/target"]`, writable files `["/h/.cargo/.package-cache"]`, scratch folder `/p/.livespec/i/s` and temporary folder `/p/.livespec/i/s/tmp`
- **THEN** the in-memory fake records the confinement unchanged; the fake accepts a read-only role without one, because refusing it is the ACP adapter's rule

### Requirement: Agent session Input delivery
Delivering an Input (input id and text) to an idle session SHALL start a turn (`started`); delivering to a running session SHALL steer the running turn at its next step without starting another turn (`steered`). Delivery MUST be idempotent per input id: a repeated input id returns the first result and delivers nothing.

#### Scenario: Delivery to an idle session starts a turn
- **WHEN** an Input is delivered to a new idle session
- **THEN** the result is `started`, the state becomes `running`, and subscribers receive `turn-started` with that input id

#### Scenario: Delivery to a running session steers
- **WHEN** a second Input is delivered while the first turn runs, and the turn is then finished
- **THEN** the result is `steered`, no second `turn-started` is emitted, and one `turn-ended` with reason `completed` follows

#### Scenario: Repeated delivery is idempotent
- **WHEN** the same input id is delivered twice
- **THEN** both calls return the same result and the agent receives the Input once

#### Scenario: Closed session refuses delivery
- **WHEN** an Input is delivered to a closed session
- **THEN** the result is an error with code `closed`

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

### Requirement: Usage records
`UsagePort` SHALL store per-step usage records (id, instant, project, optional Shaping, change, unit and session, role or `decider`, optional phase kind, agent, model id, tier and effort, `TokenUsage`, duration, optional decider entry) and list them by project, change, any of several changes (`changeIds`), session and time range (start inclusive, end exclusive) in ascending time order. All given filters SHALL combine with AND; an empty `changeIds` list MUST match no record.

#### Scenario: Records list in time order
- **WHEN** three records of one change are recorded out of time order and listed by that change
- **THEN** they are returned in ascending time order and records of other changes are absent

#### Scenario: Records filter by project
- **WHEN** records of two projects are listed by one project
- **THEN** only that project's records are returned

#### Scenario: Records filter by session and time range
- **WHEN** records of two sessions at day 1, 2 and 3 are listed by one session from day 2 inclusive to day 3 exclusive
- **THEN** only that session's record at day 2 is returned

#### Scenario: Records filter by many changes
- **WHEN** records of three changes are listed with `changeIds` naming two of them
- **THEN** the records of those two changes are returned in ascending time order and the third change's records are absent

#### Scenario: Many changes combine with other filters
- **WHEN** records of two changes in two projects are listed with `changeIds` naming both changes and one project
- **THEN** only the records of that project are returned

#### Scenario: Empty change list matches nothing
- **WHEN** records exist and `changeIds` is an empty list
- **THEN** no record is returned

### Requirement: Usage recording is idempotent
Recording the same id again with the same content MUST succeed without a duplicate; recording an id again with different content MUST be an error with code `conflict` and leave the stored record unchanged.

#### Scenario: Recording is idempotent
- **WHEN** the same record is recorded twice
- **THEN** listing returns it once

#### Scenario: Conflicting record is refused
- **WHEN** a record is recorded again with the same id and different tokens
- **THEN** the result is an error with code `conflict` and the stored record is unchanged

### Requirement: Usage retention
`UsagePort` SHALL delete every record older than a given cutoff and return the number deleted.

#### Scenario: Retention deletes old records only
- **WHEN** records at day 1, day 50 and day 100 exist and records before day 8 are deleted
- **THEN** the call returns 1 and the records at day 50 and day 100 remain

### Requirement: Deterministic fakes
Every fake SHALL be deterministic: identifiers come from a counter or an injected `IdGenerator`, and time from an injected `Clock`.

#### Scenario: Fakes are repeatable
- **WHEN** the same sequence of calls runs twice against two new fakes built with the same clock start
- **THEN** both runs return equal results, ids included

### Requirement: Fake control hooks
Fakes SHALL offer control hooks for the situations application tests need: seeding repositories and branch heads and setting checks on the forge fake; writing and reading files in the git fake and scripting the clone progress a remote reports; defining command outcomes in the Verify fake; arranging answers and failures per decision in the decider fake; holding turns and recording delivered Inputs in the agent session fake. A held turn or a held clone SHALL end only on an explicit control call, a cancel or a request the test names, never after a delay.

#### Scenario: Forge checks can be arranged
- **WHEN** a test sets the checks of a pull request on the forge fake to one failing check
- **THEN** reading the check summary returns state `failure` with that check

#### Scenario: Decider failures can be arranged
- **WHEN** a test arranges the session decision of the decider fake to fail with `unavailable`
- **THEN** the next session decision returns an error with code `unavailable`

#### Scenario: Delivered Inputs are recorded
- **WHEN** two Inputs are delivered to a session of the agent session fake
- **THEN** the fake's record of delivered Inputs lists both, in order, once each

#### Scenario: Clone progress can be scripted
- **WHEN** a test scripts the git fake's remote to report 10, 50 and 100 percent and clones it with an `onProgress` callback
- **THEN** the callback receives those values in order with phase `receiving`, then `resolving` at 100

#### Scenario: Clone can be held for a cancel
- **WHEN** a test holds the git fake's clone, aborts the signal and releases it
- **THEN** the clone returns an error with code `failed` and `details.cancelled` true, and no directory remains

#### Scenario: Held turn waits for its control
- **WHEN** a test holds a turn of the agent session fake and does not release it
- **THEN** the turn stays running until the test releases or cancels it, whatever time passes

### Requirement: Logger port
`Logger` SHALL expose `debug`, `info`, `warn` and `error`, each taking a message and optional fields, and `child(fields)`, which returns a logger that adds those fields to every entry. Logging MUST NOT throw to the caller, whatever the fields hold. The `fakes` entry SHALL provide `noopLogger`, which discards every entry, and the `system` entry SHALL re-export it.

#### Scenario: Logging never throws
- **WHEN** a logger logs at every level with fields holding an `Error`, `undefined` and an object that refers to itself
- **THEN** every call returns normally

#### Scenario: Child logger never throws
- **WHEN** `child({ module: "x" })` is called on a logger and the child logs at every level
- **THEN** every call returns normally

### Requirement: Tracer port
`Tracer` SHALL expose `span(name, fn, attributes?)`, which runs `fn` with a `Span` and returns `fn`'s result, ending the span when `fn` returns or its promise settles; an error thrown or rejected by `fn` MUST reach the caller unchanged. `Span` SHALL expose `setAttribute(key, value)` and `recordError(error)`. The `fakes` entry SHALL provide `noopTracer`, which runs `fn` without recording anything, and the `system` entry SHALL re-export it.

#### Scenario: Span returns sync and async results
- **WHEN** `span("a", () => 1)` and `span("b", async () => 2)` are called
- **THEN** the first returns 1 and the second resolves to 2

#### Scenario: Errors pass through
- **WHEN** `fn` throws `E` synchronously, or returns a promise that rejects with `E`
- **THEN** `span` throws `E`, or returns a promise that rejects with `E`

### Requirement: Application helpers entry
The `@livespec/contracts/app` entry SHALL export exactly `traced` and `publishAfterCommit`, and the root entry MUST NOT export either.

#### Scenario: Helpers stay off the root entry
- **WHEN** the root entry `@livespec/contracts` is imported
- **THEN** it exports neither `traced` nor `publishAfterCommit`

### Requirement: Traced application operations
`traced(tracer, name, attributes, fn)` SHALL run `fn` inside a span named `name` opened with `attributes` and return the `Result` that `fn` resolves to. When that result is refused, it SHALL set the span attribute `error.code` to the error's code; a successful result MUST NOT set `error.code`.

#### Scenario: Refusal is recorded on the span
- **WHEN** `traced` runs a function that resolves to a refused `Result` with code `not-found`
- **THEN** it returns that result and the span carries `error.code` = `not-found`

#### Scenario: Success sets no error code
- **WHEN** `traced` runs a function that resolves to a successful `Result`
- **THEN** it returns that result and the span has no `error.code` attribute

#### Scenario: Thrown errors pass through
- **WHEN** `traced` runs a function that rejects with an error
- **THEN** `traced` rejects with the same error and the span has no `error.code` attribute

### Requirement: Publish after commit
`publishAfterCommit(bus, events, logger)` SHALL publish `events`, domain events and app events alike, on `bus` and MUST NOT throw. A rejected publish SHALL be logged once as the warning `event publish failed` with the event ids and the error; each handler failure in the publish report SHALL be logged as the warning `event handler failed` with its event id and error. An empty event list MUST NOT be published.

#### Scenario: Clean publish logs nothing
- **WHEN** `publishAfterCommit` publishes an event whose handlers all succeed
- **THEN** the bus receives the event and no warning is logged

#### Scenario: Rejected publish is logged, not thrown
- **WHEN** `publishAfterCommit` is called with one event on a bus whose `publish` rejects
- **THEN** it resolves, and exactly one `event publish failed` warning is logged with that event's id and the rejection error

#### Scenario: Handler failure is logged, not thrown
- **WHEN** `publishAfterCommit` publishes an event whose subscribed handler throws
- **THEN** it resolves, and one `event handler failed` warning is logged with that event's id and the error

#### Scenario: Empty events are not published
- **WHEN** `publishAfterCommit` is called with no events
- **THEN** the bus receives no publish call and nothing is logged

#### Scenario: App events are published
- **WHEN** `publishAfterCommit` is called with one app event and a handler subscribed to its type
- **THEN** the handler receives it and no warning is logged

### Requirement: App event catalog
The root entry SHALL define every app event (app-level data, no project) as `{ id, type, occurredAt, payload }` discriminated by `type`, without `projectId`, export `AppEvent` as the union of a closed catalog separate from the domain event catalog and `APP_EVENT_TYPES` listing its types, and give each type the payload below. App and domain event type names MUST be disjoint. A change that needs another app event MUST add it to this catalog and this requirement.

#### Scenario: App payloads
- **WHEN** the app payload types are read
- **THEN** `app.settings-changed` has `version` (the new app settings version) and `changed` (the names of the changed app settings); `pools.changed` has `scope` (`orchestrator` or `worker`) and optional `agentId` and `modelId` (the pool entry concerned); `forge.connection-changed` has `connectionKey` (the opaque forge connection key); `usage.settings-changed` has `changed` (the names of the changed usage settings: `priceOverride`, `modelAlias` or `retentionDays`); `decider.tuned` has `parameter` (`effort-cuts`, `tier-cuts` or `lower-margin`), `mode` (`budget`, `standard` or `premium`), `cause` (`tune`, `revert`, `undo`, `user` or `drift`) and `line` (the display line of the change)

#### Scenario: App events carry no project
- **WHEN** an `app.settings-changed` sample is built with `id`, `type`, `occurredAt` and `payload`, and code reads `projectId` from an `AppEvent`
- **THEN** the sample type-checks as an `AppEvent`, and reading `projectId` fails the typecheck

#### Scenario: Project and app events are not interchangeable
- **WHEN** an `AppEvent` is passed where a `DomainEvent` is expected, or a `DomainEvent` where an `AppEvent` is expected
- **THEN** the typecheck fails

#### Scenario: App catalog is closed and complete
- **WHEN** `APP_EVENT_TYPES` is read
- **THEN** it lists exactly `app.settings-changed`, `pools.changed`, `forge.connection-changed`, `usage.settings-changed` and `decider.tuned`, with no duplicates and none of them in `EVENT_TYPES`

#### Scenario: App handlers switch exhaustively
- **WHEN** a function switches over `AppEvent["type"]` with an exhaustiveness check and one app event type is not handled
- **THEN** the typecheck fails

### Requirement: GitPort working files
`GitPort` SHALL list the files under a path prefix of a working directory, write files and remove files, with paths relative to the worktree root and separated by `/`. Listing SHALL take a prefix ending with `/` and return the files and symlinks present under it, tracked or untracked but not excluded, sorted by path. Writing SHALL create parent directories and replace content. Removing a missing path SHALL succeed.

#### Scenario: Written files are listed and committed
- **WHEN** `specs/a.md` and `specs/b/c.md` are written in a clean worktree, the files under `specs/` are listed, and the worktree is committed
- **THEN** the listing is `specs/a.md`, `specs/b/c.md` in that order, and the new head contains both files with the written contents

#### Scenario: Untracked files are listed
- **WHEN** `specs/x.md` is written with the subject's fixture hook and not committed, and the files under `specs/` are listed
- **THEN** the listing contains `specs/x.md`

#### Scenario: Removed file leaves the next commit
- **WHEN** a committed file `specs/a.md` is removed, a missing file `specs/none.md` is removed, and the worktree is committed
- **THEN** both removals succeed and the new head does not contain `specs/a.md`

### Requirement: GitPort working file paths
`GitPort` MUST refuse with `failed`, before touching any file, a working file path that is absolute or has an empty, `.` or `..` segment, and a listing prefix that does not end with `/`. Removing a symlink SHALL remove the link, not its target. A write MUST be refused with `failed` when an existing ancestor directory of the target is a symlink.

#### Scenario: Path escape is refused
- **WHEN** files are written or removed with path `../x.md` or `/tmp/x.md`
- **THEN** each result is an error with code `failed` and the worktree status is unchanged

#### Scenario: Prefix does not match a sibling directory
- **WHEN** `specs/a.md` and `specs-old/b.md` are written and the files under `specs/` are listed
- **THEN** the listing is `specs/a.md` only

#### Scenario: Symlinked directory is not written through
- **WHEN** with the git CLI adapter, `specs/link` is a committed symlink to `..`, and `specs/link/x.md` is written, then `specs/link` is removed
- **THEN** the write fails with `failed` and no `x.md` exists outside `specs/`, the listing under `specs/` before the removal contains `specs/link`, and the removal deletes the link and leaves its target

### Requirement: ForgePort repository permissions
Each repository listed by `ForgePort` SHALL carry `permissions` with two booleans for the account the port represents: `push` (the account can push to the repository) and `issues` (the account can create and label issues in it). The in-memory forge SHALL let a test set both per seeded repository, defaulting to `true`.

#### Scenario: Fixture repository is writable
- **WHEN** the contract suite lists the reachable repositories
- **THEN** the fixture repository has `permissions.push` and `permissions.issues` both `true`

#### Scenario: Fake reports a read-only repository
- **WHEN** the in-memory forge seeds a repository with `push` false and `issues` false and the repositories are listed
- **THEN** that repository is listed with both permissions `false`
