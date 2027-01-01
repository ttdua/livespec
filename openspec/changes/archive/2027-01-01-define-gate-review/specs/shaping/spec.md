## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Shapings package
The repository SHALL contain the workspace package `@livespec/shapings` at `packages/shapings`, following the workspace package conventions, with a root entry (domain types and rules, service, ports, migrations, SQLite repository, holder source, forge effect handlers, item source), `@livespec/shapings/review` (the review decisions run inside a caller's transaction), `@livespec/shapings/proposal` (the rules of a reviewed proposal, which reaches no storage module, so a page can load it), `@livespec/shapings/fakes` (in-memory repository and fakes of every port) and `@livespec/shapings/testing` (contract suites). Its runtime dependencies MUST be only `@livespec/contracts`, `@livespec/references` (the item source type), `@livespec/store` and `kysely`; `@livespec/packs` MAY be a development dependency used only by tests. It MUST NOT import `@livespec/changes`, `@livespec/requests`, `@livespec/projects`, `@livespec/mcp` or `@livespec/di`.

#### Scenario: Entries resolve
- **WHEN** the repository tests import the root, `review`, `proposal`, `fakes` and `testing` entries
- **THEN** each import succeeds, `proposal` reaches neither `kysely` nor `@livespec/store`, the package declares no runtime dependency outside the four allowed, and no non-test module imports a forbidden package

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
