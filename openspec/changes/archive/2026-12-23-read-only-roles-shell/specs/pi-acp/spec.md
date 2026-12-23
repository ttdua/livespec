## ADDED Requirements

### Requirement: Start time limit
The adapter SHALL wait up to 60 seconds for the first answer of a runtime process it started, because the runtime may have to build its extension cache first. Every later command SHALL keep its limit of 10 seconds. When the first answer does not come in time, the adapter SHALL answer `-32005` with a message naming the runtime and the command, and SHALL terminate the process.

#### Scenario: Slow start
- **WHEN** the runtime needs longer than the limit of a later command, but less than the start limit, to answer its first command
- **THEN** `session/new` succeeds

#### Scenario: Slow later command
- **WHEN** the runtime has answered its first command and then does not answer a later one within that command's limit
- **THEN** the adapter answers `-32005` naming the command

#### Scenario: Start that never answers
- **WHEN** the runtime answers nothing within the start limit
- **THEN** the adapter answers `-32005` naming the first command and the process is terminated
