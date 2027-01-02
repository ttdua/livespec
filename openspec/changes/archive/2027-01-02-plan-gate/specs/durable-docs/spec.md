## ADDED Requirements

### Requirement: Docs reads inside a caller's transaction
The package SHALL export the read of a project's living docs, and of those docs with a change's delta applied, through a caller's unit of work, reading only through it and answering as the service's own reads do.

#### Scenario: Unit sees its own delta
- **WHEN** a caller's unit adds a requirement to the delta of change `c1` and then reads both through the unit
- **THEN** the docs with the delta hold the requirement and the living docs do not

#### Scenario: Same docs as the service
- **WHEN** both are read through a unit and through the service for a change with a written delta
- **THEN** both give the same answer
