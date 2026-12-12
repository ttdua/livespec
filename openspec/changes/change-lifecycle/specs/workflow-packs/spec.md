## MODIFIED Requirements

### Requirement: Holder source port
The package SHALL define a `HolderSource` port returning, for a project id, the holders of the pack lock: each holder has a kind (`change` for a started and not closed change, `shaping` for an open Shaping), an id and a title when known. It SHALL ship an in-memory fake, and a contract suite that the fake passes in `bun run test`. `change-lifecycle` provides the source for changes; until `shaping` provides its source, the composition root binds no other holder source.

#### Scenario: Fake passes the contract
- **WHEN** `bun run test` runs
- **THEN** the `HolderSource` contract suite runs against the in-memory fake and passes
