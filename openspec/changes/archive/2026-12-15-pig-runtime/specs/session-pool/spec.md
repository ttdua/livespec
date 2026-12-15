## ADDED Requirements

### Requirement: Upstream pig-acp runs on the default profile
An agent whose command is the upstream `pig-acp` SHALL get the `default` profile. Launches for the roles `shaping`, `scout`, `reviewer` and `verifier` MUST leave it out of the candidates and record the existing read-only warning naming it, and its sessions MUST get HTTP MCP servers only if it advertises `mcpCapabilities.http`, with each skipped server reported as a warning.

#### Scenario: pig-acp is not offered for a reviewer
- **WHEN** a `reviewer` session is launched and the candidates hold a model of an agent with command `pig-acp` and a model of an agent with command `pi-acp`
- **THEN** only the `pi-acp` model is offered to the decider, and the session records a warning `agent <pig-acp agent id> cannot run read-only roles`

#### Scenario: pig-acp gets no HTTP MCP server
- **WHEN** a session on a `pig-acp` agent that does not advertise `mcpCapabilities.http` is created with a stdio server `docs` and an HTTP server `livespec`
- **THEN** `session/new` carries only `docs`, and subscribers receive a warning naming `livespec`

## MODIFIED Requirements

### Requirement: Agent profile selection
The adapter and the pool SHALL take the agent profile of a pool agent from one selection function over its command and arguments. The name SHALL be the command's file name or, for `npx`, `bunx` and `pnpx`, the first argument not starting with `-`, without version suffix and scope (runner flags that take a value are not supported). `pi-acp` SHALL select `pig` when its arguments hold `--runtime pig` or `--runtime=pig`, and `pi` otherwise; `opencode` and `ocd` select `opencode`, `claude-agent-acp` selects `claude`, and any other name `default`.

#### Scenario: Profiles by command
- **WHEN** profiles are selected for `/opt/bin/pi-acp`, `pi-acp` with args `["--runtime", "pig"]`, `pi-acp` with args `["--runtime=pig"]`, `pig-acp`, `opencode` with args `["acp"]`, `/usr/local/bin/ocd`, `npx` with args `["-y", "@agentclientprotocol/claude-agent-acp@0.117.1"]`, `bunx` with args `["claude-agent-acp"]` and `goose`
- **THEN** the profiles are `pi`, `pig`, `pig`, `default`, `opencode`, `opencode`, `claude`, `claude` and `default`

#### Scenario: Pool and adapter agree
- **WHEN** a session is launched on an agent with command `ocd`
- **THEN** the pool assembles the request with the `opencode` profile and the adapter opens the agent session with the `opencode` profile

### Requirement: Agent profile contents
Each agent profile SHALL declare as data the agent names it accepts from `initialize`, its steering, usage source, skill delivery method (none keeps the agent row's), read-only enforcement and, when livespec can launch it by default, a launch value of label, command and arguments, with the values of the scenarios below; per-role mode, environment and metadata are defined by the requirements that follow. An agent without its own profile is unverified, so the `default` profile MUST hold Inputs to the turn boundary. The `pig` profile MUST equal the `pi` profile in everything but its name and launch value.

#### Scenario: pi profile values
- **WHEN** the `pi` profile is read
- **THEN** it accepts `pi-acp`, with steering `ext`, usage `pi-meta`, delivery `flag`, read-only enforcement `exclude` and launch label `pi (pi-acp)`, command `pi-acp` and no arguments, and names no session mode and no environment variables

#### Scenario: pig profile values
- **WHEN** the `pig` profile is read
- **THEN** it accepts `pi-acp`, with steering `ext`, usage `pi-meta`, delivery `flag`, read-only enforcement `exclude` and launch label `PiG (pi-acp)`, command `pi-acp` and arguments `["--runtime", "pig"]`, names no session mode and no environment variables, and builds the same session metadata as `pi` for the same request

#### Scenario: opencode profile values
- **WHEN** the `opencode` profile is read
- **THEN** it accepts `OpenCode`, with steering `ext`, usage `usage`, delivery `project-dir`, read-only enforcement `permission` and launch label `opencode (opencode acp)`, command `opencode` and arguments `["acp"]`, and names no session mode

#### Scenario: Claude profile values
- **WHEN** the `claude` profile is read for each role
- **THEN** it accepts `@agentclientprotocol/claude-agent-acp`, and every role gives mode `bypassPermissions`, no environment variables, steering `ext`, usage `usage`, delivery `project-dir`, read-only enforcement `deny-list` and launch label `Claude (claude-agent-acp)`, command `npx` and arguments `["-y", "@agentclientprotocol/claude-agent-acp@0.117.1"]`

#### Scenario: default profile values
- **WHEN** the `default` profile is read
- **THEN** it accepts any name, with steering `hold`, usage `usage`, no delivery method, read-only enforcement `none`, no launch value, and no mode, environment or metadata

#### Scenario: codex-acp holds Inputs
- **WHEN** a profile is selected for an agent with command `codex-acp`, and a session on it runs on a fake agent that advertises steering while a second Input is delivered during a turn
- **THEN** the profile is `default`, the fake receives no `_session/steering`, and the Input is sent in the next `session/prompt` when the running prompt returns

### Requirement: Read-only enforcement per agent
For the roles `shaping`, `scout`, `reviewer` and `verifier`, a session on an agent whose profile enforces read-only (anything but `none`) SHALL be unable to complete a file edit, write, delete or move through the agent's built-in tools: `pi` and `pig` by the excluded tools, `claude` by its deny list, `opencode` by permission requests the policy denies with `role-read-only` and records. Writing roles SHALL get no such limit.

#### Scenario: pi reviewer excludes write tools
- **WHEN** a `pi` session is created for role `reviewer` with excluded tools `["edit", "write"]`
- **THEN** `session/new` carries `_meta.piAcp.excludeTools` `["edit", "write"]`

#### Scenario: pig reviewer excludes write tools
- **WHEN** a `pig` session is created for role `reviewer` with excluded tools `["edit", "write"]`
- **THEN** `session/new` carries `_meta.piAcp.excludeTools` `["edit", "write"]`

### Requirement: Agent smoke tests
`@livespec/session-pool` SHALL hold one smoke test per profile `pi`, `pig`, `opencode` and `claude` against the real adapter, run only when `SMOKE_<AGENT>_COMMAND` and `SMOKE_<AGENT>_MODEL` are set and the binary resolves, else skipped with the reason (`<AGENT>` is `PI`, `PIG`, `OPENCODE` or `CLAUDE`). Each SHALL create a session in a temporary git worktree, run a turn, resume on a new adapter, run a turn, check input tokens in usage, and check that a `reviewer` asked to create a file leaves none. The `pig` test SHALL also start the adapter with no `node` on its `PATH` and give the first session a stub stdio MCP server whose tool the model is asked to call, and SHALL check that the stub received the call.

#### Scenario: Smoke test without the agent
- **WHEN** the test suite runs without the opt-in variables for `claude`
- **THEN** the `claude` smoke test is reported as skipped and the suite passes

#### Scenario: PiG smoke test without PiG
- **WHEN** the test suite runs without `SMOKE_PIG_COMMAND`
- **THEN** the `pig` smoke test is reported as skipped with the variable named, and the suite passes

### Requirement: Known agent runtimes
The `@livespec/session-pool` root SHALL export `knownRuntimes()` and the type `KnownRuntime`, derived only from the profiles: one entry per profile with a launch value, in profile order, holding profile name, label, command, arguments and skill delivery (the profile's, else `flag`). Profile order SHALL be `pi`, `pig`, `opencode`, `claude`, `default`. Every entry MUST select its own profile through agent profile selection. A profile added to the profile order with a launch value SHALL appear with no other change.

#### Scenario: Default runtimes are listed
- **WHEN** the known runtimes are listed
- **THEN** the entries are, in order, `pi` (`pi (pi-acp)`, `pi-acp`, no arguments, delivery `flag`), `pig` (`PiG (pi-acp)`, `pi-acp`, `["--runtime", "pig"]`, delivery `flag`), `opencode` (`opencode (opencode acp)`, `opencode`, `["acp"]`, delivery `project-dir`) and `claude` (`Claude (claude-agent-acp)`, `npx`, `["-y", "@agentclientprotocol/claude-agent-acp@0.117.1"]`, delivery `project-dir`), and no entry names `default`

#### Scenario: Each runtime selects its own profile
- **WHEN** a profile is selected for the command and arguments of each known runtime
- **THEN** the selected profile's name equals the entry's profile name

#### Scenario: A launchable profile joins the catalog
- **WHEN** the catalog is derived from a profile list holding `pi`, then an additional profile with launch label `Extra`, command `extra-acp`, no arguments and no delivery method, then `default`
- **THEN** the entries are the `pi` runtime followed by the `Extra` runtime, and the `Extra` entry has delivery `flag`
