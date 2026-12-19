## ADDED Requirements

### Requirement: Open change list read
`listOpenChanges(projectId)` SHALL return the project's changes that are not closed, each equal to its `listChanges` row, in the same order. It MUST select them in the store and read their facts with a fixed number of repository queries and one call per status signal source, whatever the number of open or closed changes. An unknown project returns an empty list.

#### Scenario: Same rows as the full list
- **WHEN** a project has a not-started change, a started change, a merged change and an abandoned change, and `listOpenChanges` and `listChanges` are called
- **THEN** `listOpenChanges` returns the not-started and the started change, in the order of `listChanges`, each equal to its row there

#### Scenario: Unknown project
- **WHEN** `listOpenChanges` is called for a project with no change
- **THEN** the result is empty

#### Scenario: Closed changes add no query
- **WHEN** a project has 2 open changes and 1 closed change, and then the same open changes and 50 closed changes, and `listOpenChanges` is called each time
- **THEN** both calls return the 2 open changes and make the same number of repository queries and one call per signal source

#### Scenario: Dependency on a merged change
- **WHEN** an open change depends on a merged change and `listOpenChanges` is called
- **THEN** the open change's derived status equals its status in `listChanges`
