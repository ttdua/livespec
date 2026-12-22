## MODIFIED Requirements

### Requirement: Pack skills port
The package SHALL define a `PackSkills` port returning, for a pack version id, a phase id and a session role, the pack's skills (name, description and files) in pack order, or `not-found` for an unknown pack version. It SHALL ship:
- an `InMemoryPackSkills` fake;
- an `emptyPackSkills` adapter that returns no skills for any pack;
- a contract suite that the fake passes in `task test:unit`.

#### Scenario: Fake passes the contract
- **WHEN** `task test:unit` runs
- **THEN** the `PackSkills` contract suite runs against `InMemoryPackSkills` and passes
