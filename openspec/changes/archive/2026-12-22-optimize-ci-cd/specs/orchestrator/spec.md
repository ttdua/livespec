## MODIFIED Requirements

### Requirement: Orchestrator persistence
Chat messages, their references and widgets, and the project conversations SHALL be stored in the `orchestrator` module tables of the app store, and the SQLite and in-memory repositories MUST pass the same repository contract suite.

#### Scenario: Repositories pass the contract
- **WHEN** `task test:unit` runs
- **THEN** the repository contract suite passes against the SQLite and in-memory repositories
