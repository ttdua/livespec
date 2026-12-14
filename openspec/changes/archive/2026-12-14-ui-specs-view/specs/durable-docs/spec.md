## ADDED Requirements

### Requirement: Batch history read
The service SHALL provide `histories(projectId, itemIds)`, returning the versions of the listed items of the project in item id order by code point then version order, with the same content as `history` gives for each item. Ids of unknown items or of another project's items MUST be skipped, and an empty id list SHALL return an empty list. The read MUST use at most one store query, whatever the number of ids, and the SQLite and in-memory repositories SHALL pass the same contract tests for it.

#### Scenario: Several items in one read
- **WHEN** a capability and two of its requirements have versions and `histories` is read for the three ids
- **THEN** the result holds every version of the three items, each equal to its `history` entry, in item id then version order

#### Scenario: One query for many ids
- **WHEN** `histories` is read for 20 item ids on the SQLite repository
- **THEN** one query over `docs_versions` runs

#### Scenario: Foreign and unknown ids skipped
- **WHEN** `histories` is read with an id of another project's item and an id that does not exist
- **THEN** neither contributes a version and the read does not fail

#### Scenario: Empty id list
- **WHEN** `histories` is read with no id
- **THEN** it returns an empty list
