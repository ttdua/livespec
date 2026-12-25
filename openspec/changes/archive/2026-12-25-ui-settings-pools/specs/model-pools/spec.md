## MODIFIED Requirements

### Requirement: Worker agents
The worker pool SHALL hold ACP agents, each with an id, a command, arguments, a skill delivery method (`flag`, `project-dir` or `inline`), a session limit and an enabled flag. Command, arguments, delivery method, limit and enabled flag SHALL be editable. An edit that changes the command or the arguments SHALL clear the stored check result, because it was the result of another command; any other edit MUST keep it. An existing id MUST be refused with `agent-exists`.

#### Scenario: Duplicate agent is refused
- **WHEN** agent `pi` is added twice
- **THEN** the second result is an error with code `agent-exists`

#### Scenario: Agent is edited
- **WHEN** agent `pi` is edited to limit 4 and arguments `--verbose`, then disabled
- **THEN** listing agents returns `pi` with limit 4, arguments `--verbose`, disabled, and none of its models is a candidate

#### Scenario: New command clears the check
- **WHEN** agent `pi`, whose last check succeeded and which has an enabled, tiered model, is edited to another command or other arguments
- **THEN** listing agents returns `pi` without a check result, and its model is not a candidate until a later check succeeds

#### Scenario: Other edits keep the check
- **WHEN** agent `pi`, whose last check succeeded, is edited to limit 4 with the same command and arguments
- **THEN** listing agents returns `pi` with that check result

### Requirement: Check outcome
The whole check MUST finish within its timeout; on timeout the agent process MUST be killed. The timeout SHALL count from the start of the check, process start-up included, and its deadline SHALL be armed through the `Timers` port, the runtime's timers unless the probe is given others. Its result (`ok`, or the failure code `start-failed`, `timeout` or `protocol-error` with a message) and its time SHALL be stored on the agent. A check that fails MUST leave the agent's models unchanged. A check whose agent got another command or other arguments while it ran MUST store nothing and publish nothing.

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

#### Scenario: Check of a replaced command is dropped
- **WHEN** agent `pi` is edited to another command while a check of its old command runs, and that check then succeeds
- **THEN** listing agents returns `pi` without a check result, its models are unchanged and the check published no `pools.changed`
