# shaping Specification

## Purpose

TBD

## Requirements

### Requirement: Shapings package
The repository SHALL contain the workspace package `@livespec/shapings` at `packages/shapings`, following the workspace package conventions, with a root entry (domain types and rules, service, ports, migrations, SQLite repository, holder source, forge effect handlers, item source), `@livespec/shapings/review` (the review decisions run inside a caller's transaction), `@livespec/shapings/proposal` (the rules of a reviewed proposal, which reaches no storage module, so a page can load it), `@livespec/shapings/fakes` (in-memory repository and fakes of every port) and `@livespec/shapings/testing` (contract suites). Its runtime dependencies MUST be only `@livespec/contracts`, `@livespec/references` (the item source type), `@livespec/store` and `kysely`; `@livespec/packs` MAY be a development dependency used only by tests. It MUST NOT import `@livespec/changes`, `@livespec/requests`, `@livespec/projects`, `@livespec/mcp` or `@livespec/di`.

#### Scenario: Entries resolve
- **WHEN** the repository tests import the root, `review`, `proposal`, `fakes` and `testing` entries
- **THEN** each import succeeds, `proposal` reaches neither `kysely` nor `@livespec/store`, the package declares no runtime dependency outside the four allowed, and no non-test module imports a forbidden package

### Requirement: Pure Shaping domain
Modules under `packages/shapings/src/domain/` MUST import only `@livespec/contracts` and other domain modules, and MUST NOT read the clock, generate ids or random values, or call Bun or process APIs. A repository test MUST enforce this.

#### Scenario: Domain stays pure
- **WHEN** the repository guard scans `packages/shapings/src/domain/`
- **THEN** it finds no other import and no use of `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.` or `process.`

### Requirement: Shapings service surface
The package SHALL export `createShapingsService(deps)` returning a service with the commands `open`, `addSources`, `recordRelatedIssues`, `recordFindings`, `submitBrief`, `recordProgress`, `decline` and `activateQueued`, and the reads `get`, `sources`, `listShapings`, `timeline`, `shapingsVersion` and `changeIssues`. Approving and requesting changes SHALL NOT be commands of this service; they are the review decisions of "User decides the review", which run in the caller's transaction. Each command SHALL run in exactly one transaction of the shared store, in which it writes its Shaping rows, timeline rows, Shapings version bump, outbox effects and every write made through an in-unit port, and records its events; the events SHALL be published only after commit, and a command that is refused or throws SHALL leave all of these unchanged. Commands that accept a list or text SHALL validate it whole and refuse it with `invalid-shaping` (or `invalid-brief` for a brief) listing dotted paths: an empty source list, an empty or blank source version, related-issue reason or state, a blank change-request note, decline reason or progress text. Every command and review decision on an id that names no Shaping MUST be refused with `shaping-not-found`. Refusals SHALL use only these codes: `invalid-shaping`, `invalid-brief`, `shaping-not-found`, `shaping-queued`, `shaping-closed`, `brief-in-review`, `not-in-review`, `actor-not-allowed`, `review-unavailable`, `amend-not-allowed`, `names-changed`, `change-refused`, `project-not-found` and `pack-not-installed`.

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

### Requirement: Opening a Shaping
Opening a Shaping SHALL take a project id, a non-empty title, at least one source and an optional idempotency key, and SHALL validate the whole input, reporting every problem in one `invalid-shaping` error whose `details.issues` lists dotted field paths and messages. A source SHALL be an `issue` (number, version, title), a `message` (message id, version) or a `reference` (reference string, version), where the version is a non-empty string. Any source MAY also carry `content`, the text the caller read for that version (an issue body or a message text), a non-empty string of at most 20 000 characters, and `tags`, a list of distinct capability tags (`investigation`, `specification`, `planning`, `writing`, `verification`, `backend`, `frontend`, `data`, `infrastructure`, `testing`, `debugging`, `code-review`, `security-review`, `ui-design`); content over the bound, empty content, an unknown tag and a repeated tag MUST be refused with issues at `sources.<i>.content` and `sources.<i>.tags.<j>`. The Shapings package MUST NOT read the forge to fill them. The order SHALL be: validate the input; when a key is given and a Shaping of the project was opened with it, return that Shaping; resolve the project's pack pin through the `PackPins` port, where `project-not-found` and `pack-not-installed` MUST be returned unchanged and store nothing; store. The key lookup SHALL be repeated inside the storing transaction. The Shaping, its sources with their content and tags, an `opened` timeline row (and an `activated` row when it opens active), and one Shapings version bump SHALL be written in one transaction, and `shaping.opened` SHALL be published after commit. A repeated idempotency key in the same project MUST return the Shaping opened with it, unchanged whatever the new valid input, and store nothing; invalid input is refused first.

#### Scenario: Open from issues
- **WHEN** a Shaping titled `Rate limits` is opened in project `p1` with issue sources #12 (version `2026-12-01T10:00Z`) and #15
- **THEN** it is stored with both sources and their versions, its timeline has one `opened` row, and one `shaping.opened` event with its id is published

#### Scenario: Open from a routed message
- **WHEN** a Shaping is opened with one `message` source `m-7` version `1`
- **THEN** it is stored with that source

#### Scenario: Source content and tags are kept
- **WHEN** a Shaping is opened with issue #12 carrying content "Limit requests per IP" and tags `backend` and `security-review`, and message `m-7` with no content or tags
- **THEN** `get` returns #12 with that content and those tags in that order, and `m-7` with neither

#### Scenario: Invalid content and tags are refused
- **WHEN** a Shaping is opened with a source whose content has 20 001 characters and whose tags are `backend`, `cooking` and `backend`
- **THEN** the result is `invalid-shaping` with issues at `sources.0.content`, `sources.0.tags.1` and `sources.0.tags.2`, and nothing is stored

#### Scenario: Invalid input lists every issue
- **WHEN** a Shaping is opened with an empty title and no source
- **THEN** the result is `invalid-shaping` with issues at `title` and `sources` and nothing is stored

#### Scenario: Repeated idempotency key
- **WHEN** a Shaping is opened twice with key `route:m-7`
- **THEN** both calls return the same Shaping, only one Shaping exists and one `shaping.opened` event was published

### Requirement: Pack version pinned at open
Opening a Shaping SHALL store the resolved pack id, version id (`shaping.workflow_pack_version_id`) and version number, and the pin MUST NOT change for the life of the Shaping, whatever the project's pack later becomes.

#### Scenario: A later pack switch does not change the pin
- **WHEN** a Shaping opens while the project's pack `agent-skills` is at version 2, the Shaping is declined, the project switches to another pack, and the Shaping is read
- **THEN** its pin is still `agent-skills` version 2

### Requirement: Concurrency limit
The number of active Shapings across the application SHALL NOT exceed the limit read from the `ShapingLimit` port (the app setting `limits.shapingSessions`). Opening a Shaping SHALL store it `active` when fewer active Shapings exist and no Shaping is queued, and `queued` otherwise, counting inside its transaction, so a new Shaping never overtakes an older queued one. Approving or declining an active Shaping SHALL, in the same transaction, activate queued Shapings oldest first (by open time, then id, across projects) while the count is below the limit, so a Shaping that ends never leaves a free place unused. `activateQueued` SHALL do the same on its own; the application SHALL call it when the app settings change and at start. Each activation SHALL record an `activated` row and publish `shaping.activated`; a Shaping opened active SHALL also publish `shaping.activated` after `shaping.opened`. An activation of a Shaping of another project SHALL bump that project's Shapings version by one in the same transaction. Lowering the limit below the number of active Shapings MUST NOT deactivate any; new Shapings queue until the count is below the limit.

#### Scenario: The third Shaping is queued
- **WHEN** the limit is 2 and three Shapings are opened
- **THEN** the first two are active with an `activated` row, the third has status `queued` and no `activated` row, and `shaping.activated` was published for the first two only

#### Scenario: Declining frees a place
- **WHEN** the limit is 2, two Shapings are active and one is queued, and one active Shaping is declined
- **THEN** in the same transaction the queued Shaping becomes active, and `shaping.declined` then `shaping.activated` are published

#### Scenario: Activation rolls back with its decline
- **WHEN** the limit is 1, one Shaping is active and one queued, and the decline's transaction throws after the activation is written
- **THEN** the first Shaping is still active, the second still queued, and no event is published

#### Scenario: Activation in another project
- **WHEN** the limit is 1, project `p1` has an active Shaping and project `p2` a queued one, and the `p1` Shaping is declined
- **THEN** the `p2` Shaping is active, and the Shapings version of each project rose by exactly 1

#### Scenario: A new Shaping does not overtake a queued one
- **WHEN** the limit is 1 with one active and one queued Shaping, the limit is raised to 2, and a Shaping is opened before `activateQueued` runs
- **THEN** the new Shaping is `queued` and the older queued Shaping is still first in line

#### Scenario: Lowering the limit keeps active Shapings
- **WHEN** the limit is 2 with two active Shapings and it is lowered to 1
- **THEN** both stay active and the next opened Shaping is `queued`

#### Scenario: Raising the limit activates queued Shapings
- **WHEN** the limit is 1 with one active and two queued Shapings, the limit is raised to 3 and `activateQueued` runs
- **THEN** both queued Shapings become active, the older first

#### Scenario: Queued Shapings opened in the same instant activate in open order
- **WHEN** the limit is 1 with one active Shaping, two Shapings are opened under a clock that returns one instant, with the system `IdGenerator`, and the active one is declined
- **THEN** the first opened of the two queued Shapings becomes active

### Requirement: Adding sources
Adding sources to a queued or active Shaping SHALL validate them as opening does, refusing a content or tag problem with `invalid-shaping` at `sources.<i>.content` or `sources.<i>.tags.<j>`, store each new source with its version, content and tags, record a `sources-added` row and publish `shaping.step-recorded` with step `sources-added`. A source equal in kind, ref and version to the latest stored version of that source SHALL be skipped, whatever its content and tags; a known source with any other version, also one stored earlier, SHALL be stored as a new version with its own content and tags. Adding sources to an approved or declined Shaping MUST be refused with `shaping-closed`.

#### Scenario: A new version of an issue is kept
- **WHEN** issue #12 version `v1` is a source and #12 version `v2` is added
- **THEN** the Shaping lists #12 at version `v2` and both versions are stored

#### Scenario: Same source twice records once
- **WHEN** issue #12 version `v1` is added again
- **THEN** the call succeeds and nothing is stored or published

#### Scenario: Same version with other content is skipped
- **WHEN** issue #12 version `v1` with content "A" is a source and #12 version `v1` with content "B" is added
- **THEN** nothing is stored and `get` still returns content "A"

#### Scenario: A new version brings its own content
- **WHEN** issue #12 version `v1` with content "A" and tag `backend` is a source and #12 version `v2` with content "B" and no tags is added
- **THEN** `get` returns #12 at version `v2` with content "B" and no tags

#### Scenario: A source that returns to an earlier version
- **WHEN** issue #12 was stored at `v1` and then at `v2`, and #12 version `v1` is added again
- **THEN** `get` returns #12 at version `v1`

### Requirement: Related issues
Recording related issues on an active Shaping SHALL store each with its number, title, state (`open` or `closed`) and the reason it is related, replacing an earlier record of the same number, record a `related-issues-recorded` row and publish `shaping.step-recorded`. A related issue is not a source. It MUST be refused with `shaping-queued` on a queued Shaping, `brief-in-review` while the brief is in review and `shaping-closed` on a closed one.

#### Scenario: Related issues are kept apart from sources
- **WHEN** issue #9 is recorded as related with reason `same endpoint`
- **THEN** the Shaping lists #9 under related issues with that reason and not under sources

### Requirement: Findings
Recording findings on an active Shaping SHALL take 1 to N findings, each with a non-empty claim, a status `confirmed`, `refuted` or `unclear`, and at least one evidence item (`file` with path and line, `command` with command and output, or `link` with a URL), validate all of them together, store them with the current round, record a `findings-recorded` row and publish `shaping.step-recorded`. Invalid findings MUST be refused with `invalid-shaping` listing every issue and store none. It MUST be refused with `shaping-queued`, `brief-in-review` or `shaping-closed` in those states.

#### Scenario: Findings with evidence
- **WHEN** a confirmed finding with a `file` evidence and an unclear finding with a `command` evidence are recorded
- **THEN** both are stored with their status, evidence and round 1

#### Scenario: A finding without evidence is refused
- **WHEN** two findings are recorded and the second has no evidence
- **THEN** the result is `invalid-shaping` with an issue at `findings.1.evidence` and no finding is stored

### Requirement: Shaping brief
Submitting a brief SHALL validate the whole brief and report every problem in one `invalid-brief` error with dotted paths. A brief SHALL hold the user's decisions in their words, proposed changes, amendments of existing changes and a no-change reason, where the no-change reason MUST be given exactly when there is no proposed change and no amendment. A fix without a spec change is a proposed change like any other (its define phase finds no spec delta). A proposed change SHALL hold a base name matching `^[a-z0-9]+(-[a-z0-9]+)*$` of at most 41 characters and unique within the brief, a non-empty intent, scope, out of scope, affected capability and requirement references, constraints and decisions, open questions for define, a priority (default `normal`), `dependsOn` entries that each name another proposed change by index or an existing change id, work profile tags, and `covers`, the issue numbers it covers, each among the Shaping's issue sources and related issues. Proposed dependencies MUST NOT form a cycle. An amendment SHALL name an existing change id, a non-empty note and `covers`. The brief MUST be refused with `shaping-queued`, `brief-in-review` or `shaping-closed` in those states.

#### Scenario: Missing no-change reason
- **WHEN** a brief with no proposed change, no amendment and no no-change reason is submitted
- **THEN** the result is `invalid-brief` with an issue at `noChangeReason`

#### Scenario: Cover outside the sources
- **WHEN** a proposed change covers issue #99, which is neither a source nor a related issue
- **THEN** the result is `invalid-brief` with an issue at `changes.0.covers.0`

#### Scenario: Proposed dependency cycle
- **WHEN** proposed change 0 depends on 1 and 1 depends on 0
- **THEN** the result is `invalid-brief` with an issue at `changes.0.dependsOn`

#### Scenario: Invalid base name
- **WHEN** a proposed change has base `Add_Login`
- **THEN** the result is `invalid-brief` with an issue at `changes.0.base`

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
Approving, requesting changes and declining SHALL be actions of the user. Approving and requesting changes SHALL be offered only by the `@livespec/shapings/review` entry, as `approveInUnit` and `requestChangesInUnit`: each takes a caller's unit of work, the Shaping, the id of the answered review request and the Shaping limit the caller read before its transaction, `approveInUnit` also the reviewed proposal, the notes and the inline comments of the answer, reads and writes only through that unit, records its events on it for the caller to publish after commit, and acts as the user. A refusal is returned as a value and MAY have written, so the caller MUST roll its transaction back on a refusal. The entry SHALL also offer `shapingVersionInUnit`, the reference version of a Shaping read through the unit. A repository test MUST fail when any module under `packages/` outside `packages/shapings`, or any module of `apps/web` outside the composition root, imports that entry (static, dynamic or re-export) or a path into `packages/shapings/src/review`. Declining stays a command of the service; a call whose actor is not `user` MUST be refused with `actor-not-allowed`. Approving or requesting changes on a Shaping that is not in review, or is in review under another request id, MUST be refused with `not-in-review`. Refusals are checked in this order: `shaping-not-found`, `actor-not-allowed`, `shaping-closed`, `not-in-review`, then input validation (`invalid-shaping`).

#### Scenario: An agent cannot approve
- **WHEN** an agent declines a Shaping in review, and the repository guard is given a file under `packages/mcp/src/` that imports `@livespec/shapings/review`
- **THEN** the decline is `actor-not-allowed` and changes nothing, the guard reports the file, and the root entry's service has no approve or request-changes command

#### Scenario: Another request does not decide the Shaping
- **WHEN** a Shaping in review under request `r-2` is approved with request id `r-1`
- **THEN** the result is `not-in-review` and, once the caller rolls back, nothing changed

### Requirement: Approval creates the changes
Approving a Shaping in review SHALL run in the transaction that stores the user's answer to its review request. In it the package SHALL first apply the reviewed proposal (see "Reviewed proposal"). It SHALL then read through `ChangeCreator.stages` every amended change and every existing change named in a `dependsOn` of the resulting brief, and refuse with `amend-not-allowed` (naming the change) unless each amended change is a not-started change of the project, and with `invalid-brief` (issue at `changes.<i>.dependsOn.<j>`) when a named dependency is not a change of the project. It SHALL then create every proposed change through `ChangeCreator.create`, not started, in an order where each change comes after the proposed changes it depends on, with its base name, priority, `dependsOn` (proposed indexes mapped to the created change ids, existing ids kept), `shapingId`, idempotency key `shaping:<shaping id>:<round>:<index>`, and a context package whose summary holds the change's part of the brief, the decisions and the findings, and whose references list the latest version of each source at approval, the covered issues and the affected references, and whose notes are those of "Words given with an approval"; the final names SHALL be those the changes service returns. It SHALL append each amendment's note through `ChangeCreator.appendNote`; an amended change keeps its name. It SHALL then set the Shaping `approved` with the outcome (created changes with final names, amended changes), record an `approved` row, enqueue the forge effects, activate queued Shapings, and bump the Shapings version. It SHALL record on the unit the changes' events, then `shaping.approved` with the created change ids, then any `shaping.activated`, which the caller publishes in that order after commit.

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

### Requirement: No forge write before approval
The Shaping package MUST NOT write to the forge except through the effects it enqueues in the approving transaction, which commit together with the approval or not at all. Opening, adding sources, recording related issues and findings, submitting a brief, requesting changes and declining MUST NOT enqueue any effect or call a forge port.

#### Scenario: A whole Shaping before approval leaves the forge untouched
- **WHEN** a Shaping is opened from issue #12, gets findings, a related issue and a brief, and has changes requested once
- **THEN** the outbox holds no effect and the forge fake recorded no write

### Requirement: Forge effects on approval
The approving transaction SHALL enqueue: for every issue covered by a created or amended change, one `shaping.issue-label` effect adding `livespec:<name>` (the final name of a created change, the existing name of an amended one); for every issue that is an issue source or is covered, exactly one `shaping.issue-comment` effect whose body names the changes covering that issue, or when none covers it every created and amended change, or the no-change reason; and for every created change that covers no issue, exactly one `shaping.change-issue` effect. A related issue that no change covers gets no effect; a Shaping without issue sources and without covered issues that proposes no change enqueues no effect. Keys SHALL be `shaping:<id>:label:<issue>:<label>`, `shaping:<id>:comment:<issue>` and `shaping:<id>:issue:<change id>`. The package SHALL export the handlers of the three kinds over a `ShapingForge` port that resolves a project's forge and repository: the label handler ensures the label then adds it; the comment effect's body, planned at approval, ends with the line `<!-- livespec:<effect key> -->`, and the comment handler skips the issue when one of its comments contains that line; the change-issue handler ensures the label and creates the issue with it, unless an open issue already carries the label. A handler SHALL fail (so the outbox retries) when the forge returns an error.

#### Scenario: A change without a related issue gets exactly one new issue
- **WHEN** a brief proposes `rate-limit` covering #12 and `audit-log` covering no issue, it is approved, and the outbox dispatcher runs every effect twice through a recovery
- **THEN** the forge fake holds exactly one new issue, labelled `livespec:audit-log`, and #12 has label `livespec:rate-limit` and one comment

#### Scenario: Covered related issue and amendment
- **WHEN** a Shaping from message `m-1` has related issues #9 and #10, a brief creates `rate-limit` covering #9 and amends `add-login` covering #10, and it is approved
- **THEN** #9 gets label `livespec:rate-limit` and one comment, #10 gets label `livespec:add-login` and one comment, and no `shaping.change-issue` effect is enqueued

#### Scenario: Message-only Shaping with no change
- **WHEN** a Shaping from message `m-1` with no issue source approves a brief with no change and a reason
- **THEN** the outbox holds no effect

#### Scenario: Declined Shaping writes nothing
- **WHEN** a Shaping with an issue source is declined
- **THEN** the outbox holds no effect

#### Scenario: No-change outcome comments the reason
- **WHEN** a brief with no change and reason `already fixed by add-login` is approved for issue source #12
- **THEN** one `shaping.issue-comment` effect for #12 holds that reason and no label or issue effect is enqueued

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

### Requirement: Shaping derived status
A Shaping's status SHALL be derived on read and never stored: `queued`, `approved` and `declined` from its stage; for an active Shaping, `waiting-for-you` when its brief is in review or the `ShapingSignals` port reports a pending request for it, otherwise `discussing` when it has at least one finding, otherwise `investigating`.

#### Scenario: Each status from its facts
- **WHEN** Shapings are read that are, in order: queued; active without findings; active with a finding; active with a pending question signal; in review; approved; declined
- **THEN** their statuses are `queued`, `investigating`, `discussing`, `waiting-for-you`, `waiting-for-you`, `approved` and `declined`

### Requirement: Shaping holder source
The package SHALL provide a holder source, built from the Shapings repository alone, whose holders for a project are its queued and active Shapings, each with kind `shaping`, its id and its title. Approved and declined Shapings MUST NOT hold the pack. It SHALL pass the `HolderSource` contract suite of `@livespec/packs/testing`.

#### Scenario: An open Shaping holds the pack
- **WHEN** a project has an active Shaping `Rate limits`, a queued one and a declined one
- **THEN** the holder source returns exactly the active and the queued Shaping with kind `shaping`

### Requirement: Shaping list read
`listShapings(projectId)` SHALL return every Shaping of the project in one call, ordered by open time then id, each with its title, stage, derived status, round, sources (latest version of each, with their tags and without their content), related issue count, finding counts by status, pin, outcome (created and amended changes with names) and its open, activation, close and last update times. It MUST read with a fixed number of queries and call the `ShapingSignals` port once per call, whatever the number of Shapings. An unknown project SHALL return an empty list. `get(id)` SHALL return one Shaping with its sources (latest version of each, with their content and tags), related issues, findings and current brief, and `timeline(id)` its rows in order. Sources stored before content and tags existed SHALL read back without them.

#### Scenario: One call, every status
- **WHEN** a project has 1 Shaping and then 20 Shapings and `listShapings` is called each time
- **THEN** each row carries its status, and both calls make the same number of repository queries and one call to the signals port

#### Scenario: The list leaves content out
- **WHEN** a Shaping has issue #12 with content "Limit requests per IP" and tag `backend`, and `listShapings` is called
- **THEN** its row lists #12 with tag `backend` and no content

#### Scenario: Restart keeps content and tags
- **WHEN** a Shaping is opened with a source carrying content and tags, the store is closed and reopened by a new service, and `get` is called
- **THEN** the source reads back with the same content and tags

### Requirement: Shapings version
Each project SHALL have a Shapings version, starting at 0, increased by exactly 1 in every transaction that appends at least one Shaping timeline row of the project, whatever the number of rows and Shapings of the project it touches, and readable in one call. A refused command MUST NOT change it.

#### Scenario: Approval with an activation bumps once
- **WHEN** the limit is 1, a project has a Shaping in review and a queued one, and the first is approved
- **THEN** the second is active and the project's Shapings version rose by exactly 1

#### Scenario: Refusals keep the version
- **WHEN** a Shaping is opened, a finding is recorded, and then an agent's decline is refused
- **THEN** the version went from 0 to 2

### Requirement: Shaping timeline
Every command that changes a Shaping SHALL append timeline rows in the same transaction: `opened`, `activated`, `sources-added`, `related-issues-recorded`, `findings-recorded`, `brief-submitted`, `progress`, `changes-requested`, `approved`, `declined`. A row SHALL hold a sequence number per Shaping, its kind, the time, the actor (`user`, `agent` or `application`), the round and, when relevant, a detail (note, reason, request id, counts or progress text). Rows MUST NOT be changed or deleted.

#### Scenario: Rows in order
- **WHEN** a Shaping is opened active, gets a finding, a progress entry, a brief, a changes request, a second brief and is approved
- **THEN** its timeline is `opened`, `activated`, `findings-recorded`, `progress`, `brief-submitted`, `changes-requested`, `brief-submitted`, `approved`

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

### Requirement: Shaping progress
`recordProgress(id, text, actor)` SHALL append a `progress` timeline row recording the actor as given (any of `user`, `agent` and `application`) with the trimmed text as its detail, and bump the Shapings version, in one transaction, on an active Shaping, also while its brief is in review. It SHALL publish `shaping.step-recorded` with step `progress` after commit, so open screens show it.

#### Scenario: Progress during review
- **WHEN** an agent records progress `surveyed the rate limiter` on a Shaping whose brief is in review
- **THEN** its timeline ends with a `progress` row, actor `agent`, holding that text, the Shapings version rose by 1, and one `shaping.step-recorded` event with step `progress` was published

### Requirement: Shaping progress refusals
Recording progress MUST be refused, checked in this order: `shaping-not-found` for an unknown id; `shaping-queued` on a queued Shaping and `shaping-closed` on an approved or declined one; then `invalid-shaping` with an issue at `text` unless the text is 1 to 200 characters on one line after trimming. A refusal MUST store nothing.

#### Scenario: Progress on a queued or closed Shaping
- **WHEN** progress is recorded on a queued Shaping and on a declined Shaping
- **THEN** the results are `shaping-queued` and `shaping-closed` and nothing is stored

#### Scenario: Progress on an unknown Shaping
- **WHEN** progress is recorded on a Shaping id that does not exist
- **THEN** the result is `shaping-not-found`

#### Scenario: Multi-line progress
- **WHEN** progress `a\nb` is recorded on an active Shaping
- **THEN** the result is `invalid-shaping` with an issue at `text` and the Shapings version is unchanged

### Requirement: Change issues read
`changeIssues(projectId)` SHALL return, in one call, a map from change id to the issue numbers covered by that change in each approved Shaping that created it (its brief entry's `covers`) or amended it (its amendment's `covers`). Numbers SHALL be merged across Shapings, distinct and sorted ascending; a change with no covered issue is absent, and a brief entry with no created change is skipped. Queued, active and declined Shapings MUST NOT contribute. The approving transaction SHALL record the change issues of the approved Shaping, and `changeIssues` SHALL return the recorded change issues of the project without reading or parsing any brief. The read MUST use a fixed number of queries and MUST NOT read Shaping rows.

#### Scenario: Created and amended changes carry their issues
- **WHEN** a brief creates `rate-limit` covering #12 and #9 and amends `add-login` covering #10, and it is approved
- **THEN** `changeIssues` maps `rate-limit` to [9, 12] and `add-login` to [10]

#### Scenario: Two Shapings cover one change
- **WHEN** one approved Shaping created `rate-limit` covering #12 and a later approved Shaping amended `rate-limit` covering #12 and #14
- **THEN** `changeIssues` maps `rate-limit` to [12, 14]

#### Scenario: Open and declined Shapings do not count
- **WHEN** a Shaping in review proposes `audit-log` covering #20 and a declined Shaping named #21
- **THEN** `changeIssues` returns an empty map

#### Scenario: Fixed number of queries
- **WHEN** a project has 1 approved Shaping and then 20 approved Shapings and `changeIssues` is called each time
- **THEN** both calls make the same number of repository queries

#### Scenario: Refused approval records no change issues
- **WHEN** approving a Shaping whose brief creates `rate-limit` covering #12 is refused by the change creator
- **THEN** `changeIssues` returns an empty map

#### Scenario: Read does not parse briefs
- **WHEN** a Shaping is approved and its stored brief is then made unreadable, and `changeIssues` is called
- **THEN** it returns the change issues recorded at approval

### Requirement: Stored sources read
`sources(id)` SHALL return every stored version of a Shaping's sources with its sequence number, content and tags, in sequence order, in one store query, and an empty list for an unknown Shaping. A sequence number MUST never change or be used again in its Shaping.

#### Scenario: Every version with its number
- **WHEN** a Shaping is opened with issue #12 version `v1` and message `m-7`, then #12 version `v2` is added
- **THEN** `sources` returns #12 `v1` with number 1, `m-7` with number 2 and #12 `v2` with number 3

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

### Requirement: Reviewed proposal
An approval SHALL take the reviewed proposal: for each proposed change of the brief, in brief order, its base name, priority and dependencies as the user left them and the final name the user saw. The other fields of the brief MUST NOT be editable. The changes SHALL be created from the brief with the proposal applied, and that brief SHALL be stored with the approval. An approval that names no edit in this specification carries the brief's own values.

#### Scenario: Edited proposal is what is created
- **WHEN** a brief proposes `rate-limit` and `per-ip-cap` depending on it, and it is approved with `rate-limit` renamed to `request-limit` at priority `high` and `per-ip-cap` without a dependency
- **THEN** the change creator fake holds `request-limit` with priority `high` and `per-ip-cap` with no dependency, each with its intent, and the Shaping's brief reads the edited fields

### Requirement: Reviewed proposal is checked
The proposal SHALL be checked whole and refused with `invalid-brief` and dotted paths when it is missing while the brief proposes changes, when the number of entries differs, or when it breaks a rule of "Shaping brief". A dependency SHALL name another proposed change by index or an existing change that the brief already names as a dependency or an amendment.

#### Scenario: Invalid edits
- **WHEN** approvals are given a proposal with base `Rate Limit`, one with the same base twice, one whose two changes depend on each other, one naming an existing change the brief does not name, and none at all
- **THEN** each result is `invalid-brief`, with issues at `changes.0.base`, `changes.1.base`, `changes.0.dependsOn` and `changes.1.dependsOn`, `changes.0.dependsOn.0` and `changes`

### Requirement: Named changes of the reviewed proposal
The proposal SHALL be checked before `amend-not-allowed` and before the check that named changes exist; both SHALL read the brief with the proposal applied.

#### Scenario: Removing a dependency on an unknown change
- **WHEN** a brief's change depends on a change id that is not in the project, and it is approved with that dependency removed
- **THEN** the change is created without it

### Requirement: Approved names are the shown names
When a created change gets another name than the one the user saw, the approval MUST be refused with `names-changed` naming both.

#### Scenario: Name taken after it was shown
- **WHEN** a proposal shows the final name `rate-limit`, a change `rate-limit` is created, and the Shaping is approved
- **THEN** the result is `names-changed` naming `rate-limit` and `rate-limit-2`, and once the caller rolls back no change was created and the Shaping is in review

#### Scenario: Shown suffix is accepted
- **WHEN** the project has `rate-limit` and a brief proposing `rate-limit` is approved with the final name `rate-limit-2` shown
- **THEN** the change `rate-limit-2` is created

### Requirement: Words given with an approval
The notes of an approval SHALL be added as a note to the context package of every created change and appended to every amended change after the amendment's own note. A comment about a proposed change, whose target is `proposed/<base name in the submitted brief>`, SHALL be added to the context package of that change only; any other comment SHALL be treated as notes. Blank notes add nothing. When the brief proposes and amends no change, the words MUST NOT refuse the approval.

#### Scenario: Notes reach every change
- **WHEN** a brief proposing `rate-limit` and `per-ip-cap` and amending `add-login` is approved with notes `Keep the X header`
- **THEN** the context packages of both created changes hold that note, and `add-login` got the amendment's note and then `Keep the X header`

#### Scenario: Comment reaches its change
- **WHEN** that brief is approved with the comment `Per route, please` on `proposed/rate-limit`, and `rate-limit` was renamed in the proposal
- **THEN** only the renamed change's context package holds `Per route, please`

#### Scenario: Approval without words
- **WHEN** a brief is approved with blank notes, no comment and an unedited proposal
- **THEN** the created change's context package has the summary and references of the brief and no note

#### Scenario: No change to receive the notes
- **WHEN** a brief with a no-change reason is approved with notes
- **THEN** the Shaping is approved and no change is created or amended

### Requirement: Requested edits as comments
The `proposal` entry SHALL turn the differences between a brief and a reviewed proposal into inline comments, one per edited field, each with the target `proposed/<base>`, the base as label and a text naming the field and the wanted value, dependencies by name. Unedited fields give none.

#### Scenario: Edited fields as comments
- **WHEN** `rate-limit` was renamed to `request-limit` and set to priority `high`
- **THEN** there are two comments on `proposed/rate-limit`, one naming `request-limit` and one naming `high`
