## ADDED Requirements

### Requirement: Failed clean-up of a failed start
When start-up fails after the instance was acquired, stopping the server, disposing the container and releasing the instance SHALL each be tried. A step that fails SHALL be reported on stderr with its name and MUST NOT stop the other steps. The error that stopped the start SHALL be printed, and the process SHALL exit with status 1.

#### Scenario: Server cannot be stopped
- **WHEN** start-up fails with `E` after the server listens, and stopping the server and disposing the container fail too
- **THEN** stderr names both failed steps and `E`, the instance is released, and the process exits with status 1

#### Scenario: Instance file cannot be read
- **WHEN** start-up fails with `E` and the instance file cannot be read for a reason other than being absent
- **THEN** stderr names the failed release and `E`, and the process exits with status 1

### Requirement: Instance files that cannot be read
Only an absent instance file or takeover lock SHALL count as missing when the application gives it up. A takeover lock that cannot be read or removed SHALL be reported on stderr, and MUST NOT fail the launch or replace its error. An instance file that cannot be read during shutdown SHALL be reported on stderr, and the process SHALL still exit with status 0.

#### Scenario: Takeover lock cannot be read
- **WHEN** a launch replaced a stale instance file and its own takeover lock cannot be read afterwards
- **THEN** stderr names the lock's failed release and the launch goes on

#### Scenario: Instance file cannot be read at shutdown
- **WHEN** the application receives `SIGTERM` and its instance file cannot be read
- **THEN** stderr names the failed clean-up and the process exits with status 0
