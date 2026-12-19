## MODIFIED Requirements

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

### Requirement: Shapings persistence
Shapings, sources, related issues, findings, timeline rows, change issues and Shapings versions SHALL be stored in the shared SQLite database through the migration set `shapings`. The migration that adds the change issues SHALL fill them from the Shapings already approved, giving the same map `changeIssues` gave before it. The `fakes` entry SHALL provide an in-memory repository, and it and the SQLite repository SHALL pass the same repository contract suite. Events SHALL be published only after the transaction commits.

#### Scenario: Restart keeps the Shaping
- **WHEN** a Shaping is opened, gets findings and a brief, the store is closed and reopened by a new service
- **THEN** the Shaping, its pin, sources, findings, brief, timeline and the Shapings version read back unchanged

#### Scenario: Rollback publishes nothing
- **WHEN** a command's transaction throws after recording its event
- **THEN** nothing is stored and no event is published

#### Scenario: Every command writes in one transaction
- **WHEN** each command (open, addSources, recordRelatedIssues, recordFindings, submitBrief, recordProgress, requestChanges, approve, decline, activateQueued) is run, each with a fixture where it writes (for `activateQueued`, a queued Shaping and a free place; for `approve`, a brief whose created change covers an issue), on a SQLite test store that fails the last Shapings version update of the command's transaction
- **THEN** after each, the Shaping, its rows, the change issues, the Shapings version, the outbox and the tables of the in-unit fakes are as before the call, and no event was published

#### Scenario: Existing approvals are backfilled
- **WHEN** a store migrated up to the migration before the change issues holds, in one project:
  - approved Shaping A whose brief entry 0 covers #12 and #9 and whose outcome created `rate-limit` from entry 0, and whose brief entry 1 covers #30 with no created change for index 1 in the outcome,
  - approved Shaping B whose brief amends `rate-limit` covering #14 and `add-login` covering nothing, both listed as amended in its outcome,
  - declined Shaping C whose brief entry 0 covers #40,
  and the store is then migrated to the latest version
- **THEN** `changeIssues` maps `rate-limit` to [9, 12, 14] and holds no other entry (#30 has no created change, `add-login` covers nothing, C is not approved)
