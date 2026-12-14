## ADDED Requirements

### Requirement: Agent profile selection
The adapter and the pool SHALL take the agent profile of a pool agent from one selection function over its command and arguments. The name SHALL be the command's file name or, for `npx`, `bunx` and `pnpx`, the first argument not starting with `-`, without version suffix and scope (runner flags that take a value are not supported). `pi-acp` SHALL select `pi`, `opencode` and `ocd` select `opencode`, `claude-agent-acp` selects `claude`, and any other name `default`.

#### Scenario: Profiles by command
- **WHEN** profiles are selected for `/opt/bin/pi-acp`, `opencode` with args `["acp"]`, `/usr/local/bin/ocd`, `npx` with args `["-y", "@agentclientprotocol/claude-agent-acp@0.117.1"]`, `bunx` with args `["claude-agent-acp"]` and `goose`
- **THEN** the profiles are `pi`, `opencode`, `opencode`, `claude`, `claude` and `default`

#### Scenario: Pool and adapter agree
- **WHEN** a session is launched on an agent with command `ocd`
- **THEN** the pool assembles the request with the `opencode` profile and the adapter opens the agent session with the `opencode` profile

### Requirement: Agent profile contents
Each agent profile SHALL declare as data the agent names it accepts from `initialize`, its steering, usage source, skill delivery method (none keeps the agent row's) and read-only enforcement, with the values of the scenarios below; per-role mode, environment and metadata are defined by the requirements that follow.

#### Scenario: pi profile values
- **WHEN** the `pi` profile is read
- **THEN** it accepts `pi-acp`, with steering `hold`, usage `pi-meta`, delivery `flag` and read-only enforcement `exclude`, and names no session mode and no environment variables

#### Scenario: opencode profile values
- **WHEN** the `opencode` profile is read
- **THEN** it accepts `OpenCode`, with steering `ext`, usage `usage`, delivery `project-dir` and read-only enforcement `permission`, and names no session mode

#### Scenario: Claude profile values
- **WHEN** the `claude` profile is read for each role
- **THEN** it accepts `@agentclientprotocol/claude-agent-acp`, and every role gives mode `bypassPermissions`, no environment variables, steering `ext`, usage `usage`, delivery `project-dir` and read-only enforcement `deny-list`

#### Scenario: default profile values
- **WHEN** the `default` profile is read
- **THEN** it accepts any name, with steering `ext`, usage `usage`, no delivery method, read-only enforcement `none`, and no mode, environment or metadata

### Requirement: Session mode per role
When a profile names a session mode for the session's role, the adapter SHALL read the current mode from the `session/new`, `session/resume` or `session/load` answer and, before selecting model and effort, send `session/set_mode` only when it differs. A mode the agent does not offer, or a `session/set_mode` error, SHALL keep the current mode and emit a `warning` naming the mode; the session SHALL still open.

#### Scenario: Claude runs without asking
- **WHEN** a `claude` session is created for role `implementer` and the agent answers `session/new` with current mode `auto` and modes including `bypassPermissions`
- **THEN** the agent receives `session/set_mode` with `bypassPermissions` before any `session/set_config_option`

#### Scenario: Mode is set again on resume
- **WHEN** a `claude` session is resumed and the agent reports current mode `default`
- **THEN** the agent receives `session/set_mode` with `bypassPermissions`

#### Scenario: Mode not offered
- **WHEN** a `claude` session is created and the agent offers no `bypassPermissions` mode
- **THEN** no `session/set_mode` is sent, a warning names `bypassPermissions`, and the session opens

### Requirement: Read-only enforcement per agent
For the roles `shaping`, `scout`, `reviewer` and `verifier`, a session on an agent whose profile enforces read-only (anything but `none`) SHALL be unable to complete a file edit, write, delete or move through the agent's built-in tools: `pi` by the excluded tools, `claude` by its deny list, `opencode` by permission requests the policy denies with `role-read-only` and records. Writing roles SHALL get no such limit.

#### Scenario: pi reviewer excludes write tools
- **WHEN** a `pi` session is created for role `reviewer` with excluded tools `["edit", "write"]`
- **THEN** `session/new` carries `_meta.piAcp.excludeTools` `["edit", "write"]`

### Requirement: Claude deny list
The `claude` profile SHALL send a session's excluded tools as `_meta.claudeCode.options.disallowedTools`, mapping `edit` to `Edit`, `MultiEdit` and `NotebookEdit` and `write` to `Write` and passing other names unchanged, and SHALL send no `_meta.claudeCode` when no tool is excluded.

#### Scenario: Claude reviewer has no edit tools
- **WHEN** a `claude` session is created for role `reviewer` with excluded tools `["web_search", "edit", "write"]`
- **THEN** `session/new` carries `_meta.claudeCode.options.disallowedTools` `["web_search", "Edit", "MultiEdit", "NotebookEdit", "Write"]`

#### Scenario: Claude implementer has every tool
- **WHEN** a `claude` session is created for role `implementer` with no excluded tools
- **THEN** `session/new` carries no `_meta.claudeCode`

### Requirement: opencode permission requests for read-only roles
The `opencode` profile SHALL start read-only sessions with `OPENCODE_CONFIG_CONTENT` set to `{"permission":{"edit":"ask"}}`, so every edit becomes a permission request, and SHALL add no variable for writing roles.

#### Scenario: opencode reviewer edit is denied and recorded
- **WHEN** an `opencode` session is created for role `reviewer` and the agent asks permission to edit `<cwd>/src/a.ts`
- **THEN** the agent process environment holds `OPENCODE_CONFIG_CONTENT` `{"permission":{"edit":"ask"}}`, the request is rejected with reason `role-read-only`, and a `permission` update with decision `denied` is emitted

#### Scenario: opencode implementer keeps its defaults
- **WHEN** an `opencode` session is created for role `implementer`
- **THEN** the agent process environment has no `OPENCODE_CONFIG_CONTENT` added by the profile

### Requirement: Recorded agent fixtures
`@livespec/session-pool` SHALL keep recorded `initialize`, `session/new`, permission and prompt answers of opencode and claude-agent-acp as fixtures, and the adapter MUST pass tests that drive the fake ACP agent with those answers.

#### Scenario: Recorded opencode answers
- **WHEN** the fake ACP agent serves the recorded opencode `initialize` and `session/new` answers and a session is created for model `9router/gpt-6-luna` with effort `high`
- **THEN** the adapter chooses the `opencode` profile without a name warning and sends `session/set_config_option` for `model` and for `effort`

#### Scenario: Recorded claude modes
- **WHEN** the fake ACP agent serves the recorded claude `initialize` and `session/new` answers (current mode `auto`) and a `reviewer` session is created
- **THEN** the adapter chooses the `claude` profile without a name warning and sends `session/set_mode` with `bypassPermissions`

#### Scenario: Recorded claude usage
- **WHEN** the fake ACP agent serves the recorded claude prompt answer with usage input 1200, output 40 and cache read 1000
- **THEN** the turn's `turn-ended` usage is input 1200, output 40, cache read 1000

### Requirement: Agent smoke tests
`@livespec/session-pool` SHALL hold one smoke test per profile `pi`, `opencode` and `claude` against the real adapter, run only when `SMOKE_<AGENT>_COMMAND` and `SMOKE_<AGENT>_MODEL` are set and the binary resolves, else skipped with the reason. Each SHALL create a session in a temporary git worktree, run a turn, resume on a new adapter, run a turn, check input tokens in usage, and check that a `reviewer` asked to create a file leaves none.

#### Scenario: Smoke test without the agent
- **WHEN** the test suite runs without the opt-in variables for `claude`
- **THEN** the `claude` smoke test is reported as skipped and the suite passes

## MODIFIED Requirements

### Requirement: ACP client initialization
The adapter SHALL start one agent process per session from the pool agent's command and arguments, in the session's working directory, with the daemon environment without `LIVESPEC_`-prefixed variables plus the pi-acp telemetry variables plus the profile's variables for the session's role (which override the daemon's; their values MUST NOT be logged), and SHALL speak ACP protocol version 1 over its standard streams. `initialize` MUST advertise no file system, terminal or elicitation capability. The adapter SHALL read the agent's capabilities from the `initialize` answer. The agent profile SHALL be chosen from the pool agent before the process starts, as the requirement *Agent profile selection* defines; when `initialize` reports an agent name the chosen profile does not accept, a `warning` update SHALL name both. The `default` profile accepts every name.

#### Scenario: Client advertises nothing interactive
- **WHEN** a session is created on the fake ACP agent
- **THEN** the fake receives `initialize` with protocol version 1 and client capabilities without `fs`, `terminal` or `elicitation`

#### Scenario: Daemon variables do not reach the agent
- **WHEN** the daemon environment holds `LIVESPEC_TELEMETRY_DSN` and `PATH`, telemetry is on, and a session is created
- **THEN** the agent process environment has `PATH` and `PI_ACP_SENTRY_DSN`, and no `LIVESPEC_TELEMETRY_DSN`

#### Scenario: Profile variables override the daemon's
- **WHEN** the daemon environment holds `OPENCODE_CONFIG_CONTENT` `{"x":1}` and an `opencode` reviewer session is created under a recording logger at level `debug`
- **THEN** the agent process environment holds the profile's `OPENCODE_CONFIG_CONTENT`, a debug log entry names `OPENCODE_CONFIG_CONTENT`, and no log entry contains either value

#### Scenario: Reported name does not match the profile
- **WHEN** an agent with command `opencode` reports the name `Antigravity ACP Server`
- **THEN** subscribers receive a warning naming the `opencode` profile and `Antigravity ACP Server`, and the session opens

### Requirement: Session creation over ACP
Creating a session SHALL send `session/new` with the session's working directory, the MCP servers the agent can take, and the profile's metadata for the session's role; the `pi` profile MUST send `_meta.piAcp` with the excluded tools and the skill paths and MUST NOT send an allowlist, and the `claude` profile MUST NOT send `tools`. The adapter SHALL then set the profile's session mode as the requirement *Session mode per role* defines, and select the session's model and effort through `session/set_config_option` on the options of category `model` and `thought_level`, only when the current value differs, and MUST fail the creation with `failed` when the model is not among the advertised values. An agent without a `thought_level` option SHALL keep its own level. The preamble SHALL be sent ahead of the first Input only.

#### Scenario: pi session metadata
- **WHEN** a `pi` session is created with excluded tools `["write"]` and skill paths `["/s/a"]`
- **THEN** the fake receives `session/new` with `_meta.piAcp` `{ excludeTools: ["write"], skills: ["/s/a"] }` and no `tools` key

#### Scenario: Model and effort are selected by category
- **WHEN** the fake advertises option `model` (category `model`, current `a/x`) and option `thinkingLevel` (category `thought_level`, current `medium`), and a session is created for model `a/y` with effort `high`
- **THEN** the fake receives `session/set_config_option` for `model` with `a/y` and for `thinkingLevel` with `high`

#### Scenario: Unknown model fails creation
- **WHEN** a session is created for a model the agent does not advertise
- **THEN** the creation fails with `failed` and the agent process is stopped

### Requirement: Permission policy
The adapter SHALL answer every `session/request_permission` at once, without a person; no permission request SHALL ever wait for or be shown to the user as a question, and the user sees the answers on the session's activity only. It SHALL check, in this order, and deny with the first failing reason: the call has at least one location (`no-location`); every location lies inside the session's working directory after resolving symbolic links, a path that does not exist yet being resolved through its deepest existing parent (`outside-worktree`); the role may use the call's kind, the roles `shaping`, `scout`, `reviewer` and `verifier` never using `edit`, `delete` and `move` (`role-read-only`). A call that passes SHALL be allowed with an option of kind `allow_once` and reason `inside-worktree`; a denied call SHALL be rejected with an option of kind `reject_once`, or cancelled when the agent offers none. An option of kind `allow_always` MUST NOT be chosen. Each answer SHALL be emitted as a `permission` update with the tool title, kind, decision and reason, and never the tool's arguments. Requests the agent sends on the session for its own subagents SHALL be answered the same way, with the session's role and working directory. The policy covers only what an agent asks: a profile that runs writing roles without asking (claude in `bypassPermissions`, opencode with its defaults; owner decision 2026-12-14) leaves the writes it does not ask about unchecked and unrecorded.

#### Scenario: Write inside the worktree
- **WHEN** an `implementer` session's agent asks permission to edit `<cwd>/src/a.ts`
- **THEN** the `allow_once` option is chosen and a `permission` update with decision `allowed` is emitted

#### Scenario: Write outside the worktree
- **WHEN** the agent asks permission to edit `/etc/hosts`, or a path inside the worktree that is a symbolic link to `/etc`
- **THEN** the `reject_once` option is chosen and a `permission` update with decision `denied` and reason `outside-worktree` is emitted

#### Scenario: Read-only role cannot edit
- **WHEN** a `reviewer` session's agent asks permission to edit a file inside the worktree
- **THEN** the request is rejected with reason `role-read-only`

#### Scenario: New file inside the worktree
- **WHEN** an `implementer` session's agent asks permission to edit `<cwd>/new/dir/b.ts`, which does not exist yet
- **THEN** the request is allowed with reason `inside-worktree`

#### Scenario: First failing reason wins
- **WHEN** a `reviewer` session's agent asks permission to edit `/etc/hosts`
- **THEN** the request is rejected with reason `outside-worktree`

#### Scenario: Request without a location
- **WHEN** the agent asks permission for an `execute` call with no location
- **THEN** the request is rejected with reason `no-location`

#### Scenario: Agent's own subagent asks on the session
- **WHEN** a `reviewer` session's agent asks permission to edit `<cwd>/src/a.ts` with request `_meta` naming a child session of its own
- **THEN** the request is rejected with reason `role-read-only` and a `permission` update is emitted on the reviewer session

### Requirement: Session decision
Launching a session SHALL ask the global decider list for model and effort with the eligible candidates of the session's role, the efforts the candidates offer, the project's mode and frontier switch, and a rules fallback computed by the `decider-rules` session rules from the same candidates. For the roles `shaping`, `scout`, `reviewer` and `verifier`, a candidate whose agent's profile has read-only enforcement `none` MUST NOT be eligible; the first launch attempt that leaves such candidates out SHALL add one `warning` activity row naming each agent left out, and later attempts of the same session SHALL NOT repeat it. Model and effort SHALL come only from the decider list or its rules fallback, and the model MUST NOT change for the life of the session. The chosen effort MUST be clamped to the model's offered efforts. The session SHALL store the id of the decision record that chose its model and effort, and a launch waiting for a slot SHALL ask the decider list once. A launch without any eligible candidate SHALL stay `pending`.

#### Scenario: Decider picks the model
- **WHEN** a scout session is launched with two eligible candidates and the scripted decider answers the second with effort `medium`
- **THEN** the agent session is created on the second model with effort `medium`

#### Scenario: Decision is linked to the session
- **WHEN** a session is launched and the decider list records decision `d-1`
- **THEN** the stored session carries decision id `d-1`, and a restart resumes it on the same model and effort without asking the decider list

#### Scenario: Every decider fails
- **WHEN** every decider entry times out
- **THEN** the session is created with the rules decision

#### Scenario: No candidate keeps the session pending
- **WHEN** a session is launched while no model is eligible for its role, and a model becomes eligible and a slot frees
- **THEN** the session stays `pending` until then, and is created afterwards

#### Scenario: Effort is clamped
- **WHEN** the decider answers `max` for a model offering `low` to `xhigh`
- **THEN** the session is created with `xhigh`

#### Scenario: Unknown agent is not offered for a reviewer
- **WHEN** a reviewer session is launched while the candidates are a model of agent `goose` (profile `default`) and a model of agent `claude-1` (profile `claude`)
- **THEN** the decider list receives only the `claude-1` model, and the session's activity holds a warning naming `goose`

#### Scenario: Only unknown agents keep a reviewer pending
- **WHEN** a reviewer session is launched while the only candidate is a model of agent `goose` (profile `default`), and the launch is retried after a slot frees
- **THEN** the session stays `pending` and its activity holds exactly one warning naming `goose`

#### Scenario: Unknown agent still serves writing roles
- **WHEN** an implementer session is launched while the only candidate is a model of agent `goose` (profile `default`)
- **THEN** the session is created on that model

### Requirement: Session assembly
Before creating the agent session, the pool SHALL report the runtime tools the agent profile knows, then plan the session with the MCP library, prepare its skills with the skill library using the profile's delivery method or, when the profile has none, the agent row's, materialise the role's core skill and render the role prompt as the preamble (followed by the inline skills' text for the `inline` method), issue a session token, and add the livespec MCP server (`transport` `http`, name `livespec`, URL `<origin>/mcp`, header `Authorization: Bearer <token>`) to the plan's servers. The excluded tools SHALL be the plan's exclude list plus, for the roles `shaping`, `scout`, `reviewer` and `verifier`, the built-in tools `edit` and `write`. Each server the plan skipped SHALL become a session warning naming the server and the reason. Until the daemon's origin is known, a launch SHALL wait in `pending`.

#### Scenario: Livespec server is added with a token
- **WHEN** a main session is launched with origin `http://127.0.0.1:4321`
- **THEN** the agent session request carries an HTTP server `livespec` at `http://127.0.0.1:4321/mcp` whose bearer token resolves to the session's binding

#### Scenario: Launch waits for the origin
- **WHEN** a session is opened before the daemon's origin is set, and the origin is then set
- **THEN** the session stays `pending` until the origin is set and is created afterwards

#### Scenario: Skipped server is a warning
- **WHEN** the plan skips server `sentry` for `missing-variable`
- **THEN** the session's activity shows a warning naming `sentry` and `missing-variable`

#### Scenario: Runtime tools are reported before planning
- **WHEN** a session is launched on an agent whose profile reports runtime tool `web_search`
- **THEN** the MCP library receives the report before the session is planned; with the `pi` profile no report is sent

#### Scenario: Flag and inline skills
- **WHEN** a session is launched on an agent with command `goose` and delivery `flag` and another on an agent with command `goose` and delivery `inline`, each with skill `a`
- **THEN** the first request's skill paths hold `a`'s materialised path and its preamble is the role prompt, and the second request's preamble is the role prompt followed by `a`'s text

#### Scenario: Profile delivery wins over the agent row
- **WHEN** a session is launched on an agent with command `opencode` whose row says delivery `inline`
- **THEN** the skill library is asked for delivery `project-dir` and the preamble is the role prompt alone

#### Scenario: Reviewer cannot write
- **WHEN** a reviewer session is launched with a plan whose exclude list is `["web_search"]`
- **THEN** the request's excluded tools are `web_search`, `edit` and `write`
