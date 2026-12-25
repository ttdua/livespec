## ADDED Requirements

### Requirement: Probe process that cannot be killed
When a stdio server has to be killed after its check, a process that is already gone is not a failure. Any other error SHALL be logged as a warning with the server name and the error code, and MUST NOT change the outcome of the check.

#### Scenario: Process already gone
- **WHEN** the process of a checked server ended before it is killed
- **THEN** nothing is logged

#### Scenario: Kill refused
- **WHEN** killing the process of server `docs` fails with `EPERM`
- **THEN** one warning names `docs` and `EPERM`, and the outcome is the one the check reached
