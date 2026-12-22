## MODIFIED Requirements

### Requirement: Requests are stored and traced
Requests, rounds and thread messages SHALL be stored in the module `requests` tables of the app store, every write SHALL use optimistic concurrency on the request version (a write that loses the race is re-decided once on the stored request), and events SHALL be published after commit. Every command and read SHALL run in a span `requests.<name>` with the request or project id, and refusals SHALL set `error.code`. Logs MUST carry ids and codes only, never the ask, notes or message text. The SQLite repository and the in-memory repository SHALL pass the same repository contract suite.

#### Scenario: Concurrent answers
- **WHEN** two answers to the same open request are submitted at once with the current content version
- **THEN** exactly one succeeds, the other is `request-closed`, and one `request.answered` is published

#### Scenario: Repositories pass the contract
- **WHEN** `task test:unit` runs
- **THEN** the repository contract suite passes against the SQLite and in-memory repositories
