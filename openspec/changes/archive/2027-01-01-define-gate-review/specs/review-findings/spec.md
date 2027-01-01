## ADDED Requirements

### Requirement: Findings report inside a caller's transaction
The package SHALL export the report of the `ReviewFindings` adapter through a caller's unit of work, reading only through it, with the same content as "Gate and unit adapters".

#### Scenario: Unit sees a finding of its own transaction
- **WHEN** a caller's unit stores a finding of a plan review and then reads the report of that phase through the unit
- **THEN** the report lists the finding as open

#### Scenario: Same report as the adapter
- **WHEN** the report of a phase with a closed finding and a running round is read through a unit and through the adapter
- **THEN** both give the same report
