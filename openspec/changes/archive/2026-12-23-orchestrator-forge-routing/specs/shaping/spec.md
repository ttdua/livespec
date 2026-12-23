## ADDED Requirements

### Requirement: Stored sources read
`sources(id)` SHALL return every stored version of a Shaping's sources with its sequence number, content and tags, in sequence order, in one store query, and an empty list for an unknown Shaping. A sequence number MUST never change or be used again in its Shaping.

#### Scenario: Every version with its number
- **WHEN** a Shaping is opened with issue #12 version `v1` and message `m-7`, then #12 version `v2` is added
- **THEN** `sources` returns #12 `v1` with number 1, `m-7` with number 2 and #12 `v2` with number 3

## MODIFIED Requirements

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

### Requirement: Shapings service surface
The package SHALL export `createShapingsService(deps)` returning a service with the commands `open`, `addSources`, `recordRelatedIssues`, `recordFindings`, `submitBrief`, `recordProgress`, `requestChanges`, `approve`, `decline` and `activateQueued`, and the reads `get`, `sources`, `listShapings`, `timeline`, `shapingsVersion` and `changeIssues`. Each command SHALL run in exactly one transaction of the shared store, in which it writes its Shaping rows, timeline rows, Shapings version bump, outbox effects and every write made through an in-unit port, and records its events; the events SHALL be published only after commit, and a command that is refused or throws SHALL leave all of these unchanged. Commands that accept a list or text SHALL validate it whole and refuse it with `invalid-shaping` (or `invalid-brief` for a brief) listing dotted paths: an empty source list, an empty or blank source version, related-issue reason or state, a blank change-request note, decline reason or progress text. Every command on an id that names no Shaping MUST be refused with `shaping-not-found`. Refusals SHALL use only these codes: `invalid-shaping`, `invalid-brief`, `shaping-not-found`, `shaping-queued`, `shaping-closed`, `brief-in-review`, `not-in-review`, `actor-not-allowed`, `review-unavailable`, `amend-not-allowed`, `change-refused`, `project-not-found` and `pack-not-installed`.

#### Scenario: Unknown Shaping
- **WHEN** findings are recorded on a Shaping id that does not exist
- **THEN** the result is `shaping-not-found`

#### Scenario: Blank decline reason
- **WHEN** a Shaping is declined with reason `  `
- **THEN** the result is `invalid-shaping` with an issue at `reason` and nothing changes

#### Scenario: Blank change-request note
- **WHEN** changes are requested with an empty note
- **THEN** the result is `invalid-shaping` with an issue at `note` and the Shaping stays in review
