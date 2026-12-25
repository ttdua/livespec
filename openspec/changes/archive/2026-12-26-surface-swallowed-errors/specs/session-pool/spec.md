## ADDED Requirements

### Requirement: Failed trigger text read
When the Input behind a trigger cannot be read while an effort request is built, the request SHALL carry that trigger without text, the decision SHALL be made, and one warning with the session id, the Input id and the error name SHALL be logged. An Input that no longer exists is not a failure.

#### Scenario: Input read fails
- **WHEN** reading the Input of a `chat` trigger throws while the effort of a main session is decided
- **THEN** the effort is decided, the request holds no text for that trigger, and one warning names the session and the Input

### Requirement: Failed close of an agent session
When an agent answers the close of its session with an error, or does not answer within 1 second, the adapter SHALL log a warning with the session id and SHALL still stop the process.

#### Scenario: Agent refuses the close
- **WHEN** the agent answers `session/close` with an error
- **THEN** the process is stopped, the close succeeds and one warning is logged

#### Scenario: Agent does not answer the close
- **WHEN** the agent does not answer `session/close` within 1 second
- **THEN** the process is stopped, the close succeeds and one warning with code `timeout` is logged
