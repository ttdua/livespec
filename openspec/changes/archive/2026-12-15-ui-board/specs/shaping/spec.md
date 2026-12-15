## MODIFIED Requirements

### Requirement: Shapings service surface
The package SHALL export `createShapingsService(deps)` returning a service with the commands `open`, `addSources`, `recordRelatedIssues`, `recordFindings`, `submitBrief`, `requestChanges`, `approve`, `decline` and `activateQueued`, and the reads `get`, `listShapings`, `timeline`, `shapingsVersion` and `changeIssues`. Each command SHALL run in exactly one transaction of the shared store, in which it writes its Shaping rows, timeline rows, Shapings version bump, outbox effects and every write made through an in-unit port, and records its events; the events SHALL be published only after commit, and a command that is refused or throws SHALL leave all of these unchanged. Commands that accept a list or text SHALL validate it whole and refuse it with `invalid-shaping` (or `invalid-brief` for a brief) listing dotted paths: an empty source list, an empty or blank source version, related-issue reason or state, a blank change-request note or decline reason. Every command on an id that names no Shaping MUST be refused with `shaping-not-found`. Refusals SHALL use only these codes: `invalid-shaping`, `invalid-brief`, `shaping-not-found`, `shaping-queued`, `shaping-closed`, `brief-in-review`, `not-in-review`, `actor-not-allowed`, `review-unavailable`, `amend-not-allowed`, `change-refused`, `project-not-found` and `pack-not-installed`.

#### Scenario: Unknown Shaping
- **WHEN** findings are recorded on a Shaping id that does not exist
- **THEN** the result is `shaping-not-found`

#### Scenario: Blank decline reason
- **WHEN** a Shaping is declined with reason `  `
- **THEN** the result is `invalid-shaping` with an issue at `reason` and nothing changes

#### Scenario: Blank change-request note
- **WHEN** changes are requested with an empty note
- **THEN** the result is `invalid-shaping` with an issue at `note` and the Shaping stays in review

## ADDED Requirements

### Requirement: Change issues read
`changeIssues(projectId)` SHALL return, in one call, a map from change id to the issue numbers covered by that change in each approved Shaping that created it (its brief entry's `covers`) or amended it (its amendment's `covers`). Numbers SHALL be merged across Shapings, distinct and sorted ascending; a change with no covered issue is absent, and a brief entry with no created change is skipped. Queued, active and declined Shapings MUST NOT contribute. The read MUST use a fixed number of queries.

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
