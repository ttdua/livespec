## ADDED Requirements

### Requirement: Runs read inside a caller's transaction
The package SHALL export the read of a change's runs through a caller's unit of work, reading only through it, with the order and fields of "Runs of a change in one read".

#### Scenario: Same runs as the runner
- **WHEN** the runs of a change with a finished base run and a running one are read through a unit and with `list`
- **THEN** both give the same runs in the same order
