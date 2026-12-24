## ADDED Requirements

### Requirement: Shaping reference items
The package SHALL provide an item source of kind `shaping` for the reference index that handles every Shaping event and indexes the Shaping with its reference version, its title, the titles of its latest issue sources and the claims of its findings as text, its state (`queued`, `active`, `in review`, `approved` or `declined`), and the open flag set while it is queued or active. The reference version of a Shaping SHALL be 1 plus the number of its `sources-added`, `related-issues-recorded` and `findings-recorded` timeline rows, so recording progress, submitting a brief and every review decision MUST NOT change it.

#### Scenario: Shaping is indexed
- **WHEN** a Shaping `Rate limits` is opened from issue #12 `Per-IP cap` with the item source attached, and a finding `the cap is missing` is recorded
- **THEN** the index has the Shaping at version 2 with title `Rate limits`, a text holding `Per-IP cap` and `the cap is missing`, state `active` and the open flag true

#### Scenario: Progress and the brief keep the version
- **WHEN** a Shaping at version 2 gets a progress entry and a brief
- **THEN** its reference version is still 2, and its indexed state is `in review`

#### Scenario: A new source raises the version
- **WHEN** a source is added to a Shaping in review at version 2
- **THEN** its indexed version is 3

#### Scenario: Declined Shaping is indexed closed
- **WHEN** a Shaping is declined
- **THEN** its indexed state is `declined` and its open flag is false

### Requirement: Review request content
The review request of a brief SHALL carry, written by the Shapings domain: an ask of one line naming the Shaping's title, with every run of whitespace in the title replaced by one space, which asks to approve the brief, or to close the Shaping without a change when the brief gives a no-change reason; the reason for asking now, naming the round and the numbers of proposed changes and amendments; and a briefing with one line per decision, one entry per proposed change (base name, priority, intent, scope, out of scope, and when present its affected references, constraints, open questions, dependencies and covered issues), one entry per amendment (the change and its note), the no-change reason when given, and one line per finding with its status and claim. An existing change SHALL be named by its name, read through `ChangeCreator.stages`, or by its id when it is not a change of the project; a dependency on a proposed change SHALL be named by its base name.

#### Scenario: Briefing holds the brief and the findings
- **WHEN** a Shaping `Rate limits` with a confirmed finding `the cap is missing` gets a brief with decision `keep the default at 100`, a change `rate-limit` covering #12, a change `per-ip-cap` depending on `rate-limit`, and an amendment of `add-login` with note `also cover #10`
- **THEN** the review's ask names `Rate limits`, its reason names round 1, 2 changes and 1 amendment, and its briefing holds the decision, both changes with their intents, `per-ip-cap` depending on `rate-limit`, `add-login` with its note, and the finding as confirmed

#### Scenario: No-change brief
- **WHEN** a brief with no change and reason `already fixed by add-login` is submitted
- **THEN** the review asks to close the Shaping without a change and its briefing holds that reason

#### Scenario: Title with a line break
- **WHEN** a Shaping titled `Rate\nlimits` gets a brief
- **THEN** the review's ask is one line holding `Rate limits`

## MODIFIED Requirements

### Requirement: Shapings package
The repository SHALL contain the workspace package `@livespec/shapings` at `packages/shapings`, following the workspace package conventions, with a root entry (domain types and rules, service, ports, migrations, SQLite repository, holder source, forge effect handlers, item source), `@livespec/shapings/review` (the review decisions run inside a caller's transaction), `@livespec/shapings/fakes` (in-memory repository and fakes of every port) and `@livespec/shapings/testing` (contract suites). Its runtime dependencies MUST be only `@livespec/contracts`, `@livespec/references` (the item source type), `@livespec/store` and `kysely`; `@livespec/packs` MAY be a development dependency used only by tests. It MUST NOT import `@livespec/changes`, `@livespec/requests`, `@livespec/projects`, `@livespec/mcp` or `@livespec/di`.

#### Scenario: Entries resolve
- **WHEN** the repository tests import the root, `review`, `fakes` and `testing` entries
- **THEN** each import succeeds, the package declares no runtime dependency outside the four allowed, and no non-test module imports a forbidden package

### Requirement: Shapings service surface
The package SHALL export `createShapingsService(deps)` returning a service with the commands `open`, `addSources`, `recordRelatedIssues`, `recordFindings`, `submitBrief`, `recordProgress`, `decline` and `activateQueued`, and the reads `get`, `sources`, `listShapings`, `timeline`, `shapingsVersion` and `changeIssues`. Approving and requesting changes SHALL NOT be commands of this service; they are the review decisions of "User decides the review", which run in the caller's transaction. Each command SHALL run in exactly one transaction of the shared store, in which it writes its Shaping rows, timeline rows, Shapings version bump, outbox effects and every write made through an in-unit port, and records its events; the events SHALL be published only after commit, and a command that is refused or throws SHALL leave all of these unchanged. Commands that accept a list or text SHALL validate it whole and refuse it with `invalid-shaping` (or `invalid-brief` for a brief) listing dotted paths: an empty source list, an empty or blank source version, related-issue reason or state, a blank change-request note, decline reason or progress text. Every command and review decision on an id that names no Shaping MUST be refused with `shaping-not-found`. Refusals SHALL use only these codes: `invalid-shaping`, `invalid-brief`, `shaping-not-found`, `shaping-queued`, `shaping-closed`, `brief-in-review`, `not-in-review`, `actor-not-allowed`, `review-unavailable`, `amend-not-allowed`, `change-refused`, `project-not-found` and `pack-not-installed`.

#### Scenario: Unknown Shaping
- **WHEN** findings are recorded on a Shaping id that does not exist
- **THEN** the result is `shaping-not-found`

#### Scenario: Blank decline reason
- **WHEN** a Shaping is declined with reason `  `
- **THEN** the result is `invalid-shaping` with an issue at `reason` and nothing changes

#### Scenario: Blank change-request note
- **WHEN** the review decision to request changes is made with an empty note
- **THEN** the result is `invalid-shaping` with an issue at `note` and the Shaping stays in review

### Requirement: Shapings ports
The package SHALL define these ports, each with an in-memory fake in `fakes`: `PackPins.pin(projectId)` returning pack id, version id and number or `project-not-found` / `pack-not-installed`; `ShapingLimit.max()` returning an integer of at least 1; `ShapingSignals.pending(projectId)` returning the set of Shaping ids with a pending request; `ShapingForge.forProject(projectId)` returning a `ForgePort` and its repository or a failure; and two ports that act inside the caller's transaction, given the Shapings unit of work, so their writes commit or roll back with the Shaping's: `ShapingReviews` with `open(unit, { projectId, shapingId, version, round, content, key })` returning a request id or `unavailable`, idempotent per key, where `version` is the Shaping's reference version and `content` the review request content, and `withdraw(unit, requestId, reason)`, which does nothing for a request that is closed or not stored, and `ChangeCreator` (acting for the approving user) with `stages(unit, projectId, ids)` returning for each change id its name and stage (`not-started`, `started` or `closed`), or `missing` when it is not a change of that project, `create(unit, { projectId, base, priority, dependsOn, shapingId, context, key })` returning the created change's id and final name or a refusal code, idempotent per key, and `appendNote(unit, changeId, note)` returning success or a refusal code. The in-unit ports MUST NOT publish events themselves; they record them on the unit, which the Shapings service publishes after commit.

#### Scenario: Change creator fake is idempotent per key
- **WHEN** the change creator fake creates base `rate-limit` twice with key `shaping:s-1:1:0`
- **THEN** both calls return the same id and name and the fake holds one change

#### Scenario: Withdrawing twice changes nothing
- **WHEN** the reviews fake withdraws an open request twice, and then an id it does not hold
- **THEN** the request is withdrawn with the first reason, and no call throws

#### Scenario: In-unit writes roll back with the Shaping
- **WHEN** a unit of the Shapings service creates a change and opens a review request through the fakes and then throws
- **THEN** the fakes hold no change and no request, and no event is published

### Requirement: Shaping review request
A valid brief SHALL be stored for the current round and one `shaping-review` request SHALL be opened through `ShapingReviews.open` with key `shaping:<shaping id>:review:<round>`, the Shaping's reference version and the review request content, in the same transaction; an `unavailable` answer MUST return `review-unavailable` and roll everything back. Storing SHALL record a `brief-submitted` row with the request id and publish `shaping.step-recorded`. While the brief is in review, only adding sources, approving, requesting changes and declining SHALL be allowed. Requesting changes is a review decision (see "User decides the review"); it SHALL take a non-empty note, be allowed only while in review, end the review, increase the round by one, record a `changes-requested` row with the note and publish `shaping.step-recorded`; the next brief opens a new review request.

#### Scenario: Brief opens the review
- **WHEN** a valid brief is submitted in round 1
- **THEN** the reviews fake holds one open request with key `shaping:<id>:review:1` and the Shaping's reference version, the Shaping is in review, and its status is `waiting-for-you`

#### Scenario: Unavailable review stores nothing
- **WHEN** the reviews fake answers `unavailable` and a valid brief is submitted
- **THEN** the result is `review-unavailable`, no brief is stored and the fake holds no request

#### Scenario: Request changes starts a new round
- **WHEN** changes are requested with note `split the cap into its own change` and a new brief is submitted
- **THEN** the timeline holds `brief-submitted` (round 1), `changes-requested` and `brief-submitted` (round 2) in that order, and the second request has key `shaping:<id>:review:2`

#### Scenario: Findings are refused during review
- **WHEN** a finding is recorded while the brief is in review
- **THEN** the result is `brief-in-review` and nothing is stored

### Requirement: User decides the review
Approving, requesting changes and declining SHALL be actions of the user. Approving and requesting changes SHALL be offered only by the `@livespec/shapings/review` entry, as `approveInUnit` and `requestChangesInUnit`: each takes a caller's unit of work, the Shaping, the id of the answered review request and the Shaping limit the caller read before its transaction, reads and writes only through that unit, records its events on it for the caller to publish after commit, and acts as the user. A refusal is returned as a value and MAY have written, so the caller MUST roll its transaction back on a refusal. The entry SHALL also offer `shapingVersionInUnit`, the reference version of a Shaping read through the unit. A repository test MUST fail when any module under `packages/` outside `packages/shapings`, or any module of `apps/web` outside the composition root, imports that entry (static, dynamic or re-export) or a path into `packages/shapings/src/review`. Declining stays a command of the service; a call whose actor is not `user` MUST be refused with `actor-not-allowed`. Approving or requesting changes on a Shaping that is not in review, or is in review under another request id, MUST be refused with `not-in-review`. Refusals are checked in this order: `shaping-not-found`, `actor-not-allowed`, `shaping-closed`, `not-in-review`, then input validation (`invalid-shaping`).

#### Scenario: An agent cannot approve
- **WHEN** an agent declines a Shaping in review, and the repository guard is given a file under `packages/mcp/src/` that imports `@livespec/shapings/review`
- **THEN** the decline is `actor-not-allowed` and changes nothing, the guard reports the file, and the root entry's service has no approve or request-changes command

#### Scenario: Another request does not decide the Shaping
- **WHEN** a Shaping in review under request `r-2` is approved with request id `r-1`
- **THEN** the result is `not-in-review` and, once the caller rolls back, nothing changed

### Requirement: Approval creates the changes
Approving a Shaping in review SHALL run in the transaction that stores the user's answer to its review request. In it the package SHALL read through `ChangeCreator.stages` every amended change and every existing change named in a `dependsOn`, and refuse with `amend-not-allowed` (naming the change) unless each amended change is a not-started change of the project, and with `invalid-brief` (issue at `changes.<i>.dependsOn.<j>`) when a named dependency is not a change of the project. It SHALL then create every proposed change through `ChangeCreator.create`, not started, in an order where each change comes after the proposed changes it depends on, with its base name, priority, `dependsOn` (proposed indexes mapped to the created change ids, existing ids kept), `shapingId`, idempotency key `shaping:<shaping id>:<round>:<index>`, and a context package whose summary holds the change's part of the brief, the decisions and the findings, and whose references list the latest version of each source at approval, the covered issues and the affected references; the final names SHALL be those the changes service returns. It SHALL append each amendment's note through `ChangeCreator.appendNote`; an amended change keeps its name. It SHALL then set the Shaping `approved` with the outcome (created changes with final names, amended changes), record an `approved` row, enqueue the forge effects, activate queued Shapings, and bump the Shapings version. It SHALL record on the unit the changes' events, then `shaping.approved` with the created change ids, then any `shaping.activated`, which the caller publishes in that order after commit.

#### Scenario: Approval creates every proposed change with its dependencies
- **WHEN** a brief proposes `rate-limit` and `per-ip-cap` depending on `rate-limit`, and the Shaping is approved
- **THEN** the change creator fake holds both changes not started, `rate-limit` created first, `per-ip-cap` depending on its id, each with `shapingId`, and `shaping.approved` names both ids

#### Scenario: Final names come from the changes service
- **WHEN** the change creator fake already has `rate-limit` in the project and a brief proposing `rate-limit` is approved
- **THEN** the outcome names the created change `rate-limit-2`

#### Scenario: Amending a started change is refused
- **WHEN** a brief amends a started change and the Shaping is approved
- **THEN** the result is `amend-not-allowed` naming that change, no change is created and the Shaping stays in review

#### Scenario: Unknown existing dependency is refused
- **WHEN** a brief's proposed change depends on a change id that is not in the project and the Shaping is approved
- **THEN** the result is `invalid-brief` with an issue at `changes.0.dependsOn.0` and no change is created

#### Scenario: Amendment of a not-started change
- **WHEN** a brief amends not-started change `add-login` with note `also cover #12` covering #12, and the Shaping is approved
- **THEN** the change creator fake appended that note to `add-login`, the outcome lists it as amended, and no change is created

#### Scenario: Context package carries the brief
- **WHEN** a Shaping with issue source #12 version `v1`, one confirmed finding and decision `keep the default at 100` is approved
- **THEN** the created change's summary contains its intent, the decision and the finding's claim, and its references include `issue#12@v1`

### Requirement: Approval is all or nothing
When any step of an approval is refused or fails, the whole transaction, the answer to the review request included, SHALL roll back: no change is created, no note is appended, no forge effect is enqueued, no event is published, the review request stays open, and the Shaping stays in review in the same round, so requesting changes or declining afterwards leaves no change behind. A refusal of `ChangeCreator.create` or `appendNote` SHALL be returned as `change-refused` with the step (`create:<index>` or `amend:<change id>`) and the changes service's code. Approving again SHALL start from the beginning.

#### Scenario: A refused creation leaves nothing
- **WHEN** the change creator fake refuses the second of three creations and the Shaping is approved
- **THEN** the result is `change-refused` naming `create:1`, the fake holds no change, the outbox holds no effect, no event is published, and the Shaping is in review

#### Scenario: Decline after a refused approval creates nothing
- **WHEN** an approval was refused and the Shaping is then declined
- **THEN** it is `declined` and the change creator fake holds no change

#### Scenario: Request changes after a refused approval
- **WHEN** an approval was refused and changes are requested
- **THEN** the round increases by one and the change creator fake holds no change

### Requirement: Decline
Declining a queued or active Shaping, in review or not, SHALL take a non-empty reason and, in one transaction, set it `declined` with the reason and time, record a `declined` row, activate queued Shapings, bump the Shapings version, and after commit publish `shaping.declined` then any `shaping.activated`. Declining a Shaping in review SHALL withdraw its review request through `ShapingReviews.withdraw` with the decline reason, in the same transaction; a refused decline MUST leave the request open. A review request that is not stored MUST NOT stop the decline. A review decision on a declined Shaping MUST be refused with `shaping-closed`. Declining never creates or changes a change. Declining an approved or declined Shaping MUST be refused with `shaping-closed`.

#### Scenario: Decline ends the Shaping
- **WHEN** an active Shaping is declined with reason `duplicate of #3`
- **THEN** its status is `declined`, the timeline ends with a `declined` row holding that reason, and `shaping.declined` is published

#### Scenario: Decline during review
- **WHEN** a Shaping whose brief is in review is declined with reason `not needed`
- **THEN** its status is `declined`, no change was created, and the reviews fake holds its request withdrawn with reason `not needed`

#### Scenario: Failed withdrawal keeps the Shaping in review
- **WHEN** the reviews fake throws while a Shaping in review is declined
- **THEN** the decline fails, the Shaping is still in review, its request is open, and no event is published

#### Scenario: Late review answer after decline
- **WHEN** a Shaping declined during review is then approved through the `review` entry
- **THEN** the result is `shaping-closed` and no change is created

### Requirement: Shapings version
Each project SHALL have a Shapings version, starting at 0, increased by exactly 1 in every transaction that appends at least one Shaping timeline row of the project, whatever the number of rows and Shapings of the project it touches, and readable in one call. A refused command MUST NOT change it.

#### Scenario: Approval with an activation bumps once
- **WHEN** the limit is 1, a project has a Shaping in review and a queued one, and the first is approved
- **THEN** the second is active and the project's Shapings version rose by exactly 1

#### Scenario: Refusals keep the version
- **WHEN** a Shaping is opened, a finding is recorded, and then an agent's decline is refused
- **THEN** the version went from 0 to 2

### Requirement: Shapings persistence
Shapings, sources, related issues, findings, timeline rows, change issues and Shapings versions SHALL be stored in the shared SQLite database through the migration set `shapings`. The migration that adds the change issues SHALL fill them from the Shapings already approved, giving the same map `changeIssues` gave before it. The `fakes` entry SHALL provide an in-memory repository, and it and the SQLite repository SHALL pass the same repository contract suite. Events SHALL be published only after the transaction commits.

#### Scenario: Restart keeps the Shaping
- **WHEN** a Shaping is opened, gets findings and a brief, the store is closed and reopened by a new service
- **THEN** the Shaping, its pin, sources, findings, brief, timeline and the Shapings version read back unchanged

#### Scenario: Rollback publishes nothing
- **WHEN** a command's transaction throws after recording its event
- **THEN** nothing is stored and no event is published

#### Scenario: Every command writes in one transaction
- **WHEN** each command (open, addSources, recordRelatedIssues, recordFindings, submitBrief, recordProgress, decline, activateQueued) and each review decision (requestChanges, approve) in a caller's unit is run, each with a fixture where it writes (for `activateQueued`, a queued Shaping and a free place; for `approve`, a brief whose created change covers an issue), on a SQLite test store that fails the last Shapings version update of the command's transaction
- **THEN** after each, the Shaping, its rows, the change issues, the Shapings version, the outbox and the tables of the in-unit fakes are as before the call, and no event was published

#### Scenario: Existing approvals are backfilled
- **WHEN** a store migrated up to the migration before the change issues holds, in one project:
  - approved Shaping A whose brief entry 0 covers #12 and #9 and whose outcome created `rate-limit` from entry 0, and whose brief entry 1 covers #30 with no created change for index 1 in the outcome,
  - approved Shaping B whose brief amends `rate-limit` covering #14 and `add-login` covering nothing, both listed as amended in its outcome,
  - declined Shaping C whose brief entry 0 covers #40,
  and the store is then migrated to the latest version
- **THEN** `changeIssues` maps `rate-limit` to [9, 12, 14] and holds no other entry (#30 has no created change, `add-login` covers nothing, C is not approved)

### Requirement: Traced Shaping commands
Each command and read of the shapings service, `recordProgress` included, and each review decision (as `shapings.approve` and `shapings.requestChanges`) SHALL run inside a span of the injected `Tracer` named `shapings.<command>`, with attributes `project.id` and `shaping.id` when known; a refused command SHALL record its error code as attribute `error.code`, and failures of a port call SHALL be logged through the `Logger` without brief, finding, source or progress text.

#### Scenario: Refused command is traced
- **WHEN** an approval is refused with `amend-not-allowed`, and an agent's decline with `actor-not-allowed`
- **THEN** the spans `shapings.approve` and `shapings.decline` have `shaping.id` and the `error.code` of their refusal

#### Scenario: Progress command is traced
- **WHEN** `recordProgress` is refused with `shaping-queued`
- **THEN** the span `shapings.recordProgress` has `shaping.id` and `error.code` `shaping-queued`
