## ADDED Requirements

### Requirement: Routing record read
Reading the routing record of one message of a project SHALL return the record with its redirects and `current` routing, `routing-not-found` when the message has no record, and `store-failed` when the store fails, after logging the failure at `error` level with the project and message ids. A store failure MUST NOT be answered as `routing-not-found`.

#### Scenario: Missing record
- **WHEN** message `m-9` of project `p-1` was never recorded and its record is read
- **THEN** the result is `routing-not-found`

#### Scenario: Store failure is not a missing record
- **WHEN** the routing store fails while the record of `m-1` is read
- **THEN** the result is `store-failed`, and one `error` log entry names project `p-1` and message `m-1`
