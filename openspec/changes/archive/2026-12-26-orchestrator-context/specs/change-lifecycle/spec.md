## ADDED Requirements

### Requirement: Recently closed changes read
`listClosedSince(projectId, since)` SHALL return the project's changes closed at or after `since`, each with its id, name, outcome (`merged` or `abandoned`) and closing time, the one closed last first. It MUST select them in the store with a fixed number of repository queries whatever the number of changes. An unknown project returns an empty list.

#### Scenario: Only changes closed in the period
- **WHEN** a project has a change merged 3 days ago, one abandoned 5 days ago, one merged 30 days ago and one abandoned exactly 14 days ago and an open one, and `listClosedSince` is called with 14 days ago
- **THEN** it returns the change merged 3 days ago and then the two abandoned ones, each with its outcome and closing time

#### Scenario: Older closed changes add no query
- **WHEN** `listClosedSince` is called for a project with 1 older closed change and then with 50
- **THEN** both calls return the same rows and run the same number of repository queries
