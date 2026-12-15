## ADDED Requirements

### Requirement: Shaping progress
`recordProgress(id, text, actor)` SHALL append a `progress` timeline row recording the actor as given (any of `user`, `agent` and `application`) with the trimmed text as its detail, and bump the Shapings version, in one transaction, on an active Shaping, also while its brief is in review. It SHALL publish no event; screens follow the Shapings version.

#### Scenario: Progress during review
- **WHEN** an agent records progress `surveyed the rate limiter` on a Shaping whose brief is in review
- **THEN** its timeline ends with a `progress` row, actor `agent`, holding that text, the Shapings version rose by 1, and no event was published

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

## MODIFIED Requirements

### Requirement: Shapings service surface
The package SHALL export `createShapingsService(deps)` returning a service with the commands `open`, `addSources`, `recordRelatedIssues`, `recordFindings`, `submitBrief`, `recordProgress`, `requestChanges`, `approve`, `decline` and `activateQueued`, and the reads `get`, `listShapings`, `timeline` and `shapingsVersion`. Each command SHALL run in exactly one transaction of the shared store, in which it writes its Shaping rows, timeline rows, Shapings version bump, outbox effects and every write made through an in-unit port, and records its events; the events SHALL be published only after commit, and a command that is refused or throws SHALL leave all of these unchanged. Commands that accept a list or text SHALL validate it whole and refuse it with `invalid-shaping` (or `invalid-brief` for a brief) listing dotted paths: an empty source list, an empty or blank source version, related-issue reason or state, a blank change-request note, decline reason or progress text. Every command on an id that names no Shaping MUST be refused with `shaping-not-found`. Refusals SHALL use only these codes: `invalid-shaping`, `invalid-brief`, `shaping-not-found`, `shaping-queued`, `shaping-closed`, `brief-in-review`, `not-in-review`, `actor-not-allowed`, `review-unavailable`, `amend-not-allowed`, `change-refused`, `project-not-found` and `pack-not-installed`.

#### Scenario: Unknown Shaping
- **WHEN** findings are recorded on a Shaping id that does not exist
- **THEN** the result is `shaping-not-found`

#### Scenario: Blank decline reason
- **WHEN** a Shaping is declined with reason `  `
- **THEN** the result is `invalid-shaping` with an issue at `reason` and nothing changes

#### Scenario: Blank change-request note
- **WHEN** changes are requested with an empty note
- **THEN** the result is `invalid-shaping` with an issue at `note` and the Shaping stays in review

### Requirement: Shaping timeline
Every command that changes a Shaping SHALL append timeline rows in the same transaction: `opened`, `activated`, `sources-added`, `related-issues-recorded`, `findings-recorded`, `brief-submitted`, `progress`, `changes-requested`, `approved`, `declined`. A row SHALL hold a sequence number per Shaping, its kind, the time, the actor (`user`, `agent` or `application`), the round and, when relevant, a detail (note, reason, request id, counts or progress text). Rows MUST NOT be changed or deleted.

#### Scenario: Rows in order
- **WHEN** a Shaping is opened active, gets a finding, a progress entry, a brief, a changes request, a second brief and is approved
- **THEN** its timeline is `opened`, `activated`, `findings-recorded`, `progress`, `brief-submitted`, `changes-requested`, `brief-submitted`, `approved`

### Requirement: Shapings persistence
Shapings, sources, related issues, findings, timeline rows and Shapings versions SHALL be stored in the shared SQLite database through the migration set `shapings`. The `fakes` entry SHALL provide an in-memory repository, and it and the SQLite repository SHALL pass the same repository contract suite. Events SHALL be published only after the transaction commits.

#### Scenario: Restart keeps the Shaping
- **WHEN** a Shaping is opened, gets findings and a brief, the store is closed and reopened by a new service
- **THEN** the Shaping, its pin, sources, findings, brief, timeline and the Shapings version read back unchanged

#### Scenario: Rollback publishes nothing
- **WHEN** a command's transaction throws after recording its event
- **THEN** nothing is stored and no event is published

#### Scenario: Every command writes in one transaction
- **WHEN** each command (open, addSources, recordRelatedIssues, recordFindings, submitBrief, recordProgress, requestChanges, approve, decline, activateQueued) is run, each with a fixture where it writes (for `activateQueued`, a queued Shaping and a free place), on a SQLite test store that fails the last Shapings version update of the command's transaction
- **THEN** after each, the Shaping, its rows, the Shapings version, the outbox and the tables of the in-unit fakes are as before the call, and no event was published

### Requirement: Traced Shaping commands
Each command and read of the shapings service, `recordProgress` included, SHALL run inside a span of the injected `Tracer` named `shapings.<command>`, with attributes `project.id` and `shaping.id` when known; a refused command SHALL record its error code as attribute `error.code`, and failures of a port call SHALL be logged through the `Logger` without brief, finding, source or progress text.

#### Scenario: Refused command is traced
- **WHEN** `approve` is refused with `actor-not-allowed`
- **THEN** the span `shapings.approve` has `shaping.id` and `error.code` `actor-not-allowed`

#### Scenario: Progress command is traced
- **WHEN** `recordProgress` is refused with `shaping-queued`
- **THEN** the span `shapings.recordProgress` has `shaping.id` and `error.code` `shaping-queued`
