## MODIFIED Requirements

### Requirement: Agent profile contents
Each agent profile SHALL declare as data the agent names it accepts from `initialize`, its steering, usage source, skill delivery method (none keeps the agent row's), read-only enforcement and, when livespec can launch it by default, a launch value of label, command and arguments, with the values of the scenarios below; per-role mode, environment and metadata are defined by the requirements that follow.

#### Scenario: pi profile values
- **WHEN** the `pi` profile is read
- **THEN** it accepts `pi-acp`, with steering `hold`, usage `pi-meta`, delivery `flag`, read-only enforcement `exclude` and launch label `pi (pi-acp)`, command `pi-acp` and no arguments, and names no session mode and no environment variables

#### Scenario: opencode profile values
- **WHEN** the `opencode` profile is read
- **THEN** it accepts `OpenCode`, with steering `ext`, usage `usage`, delivery `project-dir`, read-only enforcement `permission` and launch label `opencode (opencode acp)`, command `opencode` and arguments `["acp"]`, and names no session mode

#### Scenario: Claude profile values
- **WHEN** the `claude` profile is read for each role
- **THEN** it accepts `@agentclientprotocol/claude-agent-acp`, and every role gives mode `bypassPermissions`, no environment variables, steering `ext`, usage `usage`, delivery `project-dir`, read-only enforcement `deny-list` and launch label `Claude (claude-agent-acp)`, command `npx` and arguments `["-y", "@agentclientprotocol/claude-agent-acp@0.117.1"]`

#### Scenario: default profile values
- **WHEN** the `default` profile is read
- **THEN** it accepts any name, with steering `ext`, usage `usage`, no delivery method, read-only enforcement `none`, no launch value, and no mode, environment or metadata

## ADDED Requirements

### Requirement: Known agent runtimes
The `@livespec/session-pool` root SHALL export `knownRuntimes()` and the type `KnownRuntime`, derived only from the profiles: one entry per profile with a launch value, in profile order (first appearance in agent profile selection), holding profile name, label, command, arguments and skill delivery (the profile's, else `flag`). Every entry MUST select its own profile through agent profile selection. A profile added to agent profile selection with a launch value SHALL appear with no other change.

#### Scenario: Default runtimes are listed
- **WHEN** the known runtimes are listed
- **THEN** the entries are, in order, `pi` (`pi (pi-acp)`, `pi-acp`, no arguments, delivery `flag`), `opencode` (`opencode (opencode acp)`, `opencode`, `["acp"]`, delivery `project-dir`) and `claude` (`Claude (claude-agent-acp)`, `npx`, `["-y", "@agentclientprotocol/claude-agent-acp@0.117.1"]`, delivery `project-dir`), and no entry names `default`

#### Scenario: Each runtime selects its own profile
- **WHEN** a profile is selected for the command and arguments of each known runtime
- **THEN** the selected profile's name equals the entry's profile name

#### Scenario: A launchable profile joins the catalog
- **WHEN** the catalog is derived from a profile list holding `pi`, then an additional profile with launch label `Extra`, command `extra-acp`, no arguments and no delivery method, then `default`
- **THEN** the entries are the `pi` runtime followed by the `Extra` runtime, and the `Extra` entry has delivery `flag`
