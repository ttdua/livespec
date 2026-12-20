## MODIFIED Requirements

### Requirement: Check outcome
The whole check MUST finish within its timeout; on timeout the agent process MUST be killed. The timeout SHALL count from the start of the check, process start-up included, and its deadline SHALL be armed through the `Timers` port, the runtime's timers unless the probe is given others. Its result (`ok`, or the failure code `start-failed`, `timeout` or `protocol-error` with a message) and its time SHALL be stored on the agent. A check that fails MUST leave the agent's models unchanged.

#### Scenario: Command that cannot start
- **WHEN** an agent whose command does not exist is checked
- **THEN** the stored check result is `start-failed` with a message naming the command

#### Scenario: Agent that never answers
- **WHEN** the fake ACP agent never answers `initialize`, and the check deadline expires after the fake agent has recorded its process id
- **THEN** the stored check result is `timeout`, and the process id the fake agent recorded is no longer alive

#### Scenario: Agent that hangs after the session is opened
- **WHEN** the fake ACP agent answers `initialize` and `session/new` but never answers `session/set_config_option`, and the check deadline expires after the fake agent has recorded its process id and the `session/set_config_option` request
- **THEN** the stored check result is `timeout`, and the process id the fake agent recorded is no longer alive

#### Scenario: Agent without a model option
- **WHEN** the fake ACP agent's `session/new` response has no option of category `model`
- **THEN** the stored check result is `protocol-error` with a message stating that no model option was advertised
