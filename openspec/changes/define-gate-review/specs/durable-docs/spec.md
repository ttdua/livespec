## ADDED Requirements

### Requirement: Draft reads inside a caller's transaction
The package SHALL export the read of a change's draft and of the validation issues of the docs with that change's delta applied through a caller's unit of work, reading only through it and answering as the service's own reads do.

#### Scenario: Unit sees its own write
- **WHEN** a caller's unit adds a requirement without a scenario to the delta of change `c1` and then reads the draft and the issues of `c1` through the unit
- **THEN** the draft holds the operation at the raised revision and the issues name that requirement

#### Scenario: Same answer as the service
- **WHEN** the draft and the issues of a change with a written delta are read through a unit and through the service
- **THEN** both give the same answer
