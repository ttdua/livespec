## MODIFIED Requirements

### Requirement: Change list read
`listChanges(projectId)` SHALL return every change of the project in one call, ordered by creation time then id, each with its name, priority, `dependsOn`, `followUpOf`, stage (`not-started`, `started` or `closed`, with the close outcome), pin, current phase and iteration, paused flag, derived status and every reason, its creation, start and close times, and its last update time `updatedAt` (the time of its latest timeline row). It MUST read the change rows with a fixed number of queries and call each status signal source once per call, whatever the number of changes; there SHALL be no per-change status read. An unknown project returns an empty list.

#### Scenario: One call, every status
- **WHEN** a project has 1 change and then 20 changes and `listChanges` is called each time
- **THEN** each change carries its status and reasons, and both calls make the same number of repository queries and one call per signal source

#### Scenario: Last update time
- **WHEN** a change is created at 10:00, started at 10:05 and paused at 10:20, and another change is created at 10:10 with no later row
- **THEN** `listChanges` returns `updatedAt` 10:20 for the first and 10:10 for the second
