# session-pool Specification

## Purpose

Defines `@livespec/session-pool`, the single owner of the workbench's live agent sessions. It runs any ACP v1 agent through one generic client with a small declarative profile per agent (pi first), opens sessions through the global decider list within the slot limits, delivers Inputs to running agents at their next step, re-decides effort at effort triggers (milestones, and chat, instructions, CI failures and review comments batched per step) on models whose cache survives it, answers permission requests by a worktree policy, records usage and activity, implements the change's main sessions, and resumes sessions after a restart without delivering an Input twice.

## Requirements


### Requirement: Session pool package
The workspace SHALL provide `@livespec/session-pool` with pure domain modules that import neither Kysely nor `@agentclientprotocol/sdk`, a SQLite store under the module migration set `sessions`, the session pool service, an `AgentSessionPort` adapter over ACP, a `fakes` entry with an in-memory session repository, and a `testing` entry with a scriptable fake ACP agent process (its command and arguments for a scenario file). The in-memory and SQLite repositories MUST pass the same repository contract tests, and the ACP adapter MUST pass the `AgentSessionPort` contract suite against the fake ACP agent. A scenario turn of the fake ACP agent MAY be held: `hold: true` SHALL end it on a control `finish` line or a cancel, and `hold: { steer: "<text>" }` SHALL end it right after the fake answers the first steering request whose prompt text contains `<text>` as a substring, or on a control `finish` line or a cancel. The fake MUST NOT end a held turn on a timer, a steering request without the text MUST NOT end the turn, and a scenario whose `hold` has any other value MUST be refused when the fake starts; a turn without `hold` is not held.

#### Scenario: Adapter passes the port contract
- **WHEN** the `AgentSessionPort` contract suite runs against the ACP adapter driving the fake ACP agent
- **THEN** every contract scenario passes

#### Scenario: Repositories agree
- **WHEN** the repository contract tests run against the in-memory and the SQLite session repositories
- **THEN** both pass

#### Scenario: Held turn ends on the named steer only
- **WHEN** a fake turn is held with `hold: { steer: "ci failed on main" }` and the adapter steers in `phase entry` and then `ci failed on main`
- **THEN** the turn is still running after the first steering answer, ends after the second, and the fake has received one `session/prompt`

#### Scenario: Old hold form is refused
- **WHEN** the fake ACP agent starts with a scenario whose turn has `hold: "steer"`
- **THEN** it exits with an error naming the invalid scenario, before answering `initialize`

### Requirement: ACP client initialization
The adapter SHALL start one agent process per session from the pool agent's command and arguments, in the session's working directory, with the daemon environment without `LIVESPEC_`-prefixed variables plus the pi-acp telemetry variables plus the profile's variables for the session's role (which override the daemon's; their values MUST NOT be logged), and SHALL start it in the sandbox of the `session-sandbox` capability, with that capability's temporary folder variables on top, when the session's role is read-only, and SHALL speak ACP protocol version 1 over its standard streams. `initialize` MUST advertise no file system, terminal or elicitation capability. The adapter SHALL read the agent's capabilities from the `initialize` answer. The agent profile SHALL be chosen from the pool agent before the process starts, as the requirement *Agent profile selection* defines; when `initialize` reports an agent name the chosen profile does not accept, a `warning` update SHALL name both. The `default` profile accepts every name.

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

### Requirement: MCP servers by agent capability
The adapter SHALL pass a stdio MCP server to every agent and an HTTP MCP server only to an agent that advertises `mcpCapabilities.http`, mapping the server's transport to ACP's server type. Each server left out SHALL be reported as a `warning` update naming the server only.

#### Scenario: Agent without HTTP support
- **WHEN** a session with a stdio server `docs` and an HTTP server `sentry` is created on an agent without HTTP capability
- **THEN** `session/new` carries only `docs`, and subscribers receive a warning naming `sentry`

### Requirement: Turns and steering
The adapter SHALL keep at most one prompt in flight per session. An Input delivered to an idle session SHALL start a turn with `session/prompt`. An Input delivered while a turn runs SHALL be `steered`: when the profile allows steering and the agent advertises `_meta.steering.supported`, it SHALL be sent with `_session/steering` and taken at the agent's next step; otherwise it SHALL be held and sent, with every other held Input, as the next `session/prompt` as soon as the running prompt returns, within the same turn. A turn SHALL emit one `turn-started` and one `turn-ended`, whose usage is summed over its prompts.

Every `_session/steering` request MUST carry `_meta.steering.idleBehavior: "promptRequired"`, next to the trace values. The adapter SHALL read the steering answer as follows; each of these answers SHALL keep steering on for the session:
- `{"outcome": "injected"}`: the agent owns the Input; the result is `steered`.
- `{"outcome": "promptRequired"}`, with any `reason`: the agent took nothing. While the adapter's prompt still runs, the Input SHALL be held for the next `session/prompt` of the same turn; when the session is idle, the Input SHALL start a turn.
- `{"outcome": "startedNewTurn"}`: the agent started a turn with the Input itself. The result SHALL be `steered`, the Input SHALL count as delivered, and the adapter MUST NOT send it again in a `session/prompt`. While the adapter's prompt still runs, that turn SHALL end when the prompt returns. When the session is already idle, the adapter SHALL emit a `warning` update and emit no `turn-started` for that turn.

Any other answer, or an error answer, SHALL turn steering off for the rest of the session, hold Inputs to the turn boundary, and log a warning that steering is unavailable.

After an interrupt, "Interrupt does not wait for the agent" SHALL take precedence for held Inputs and for `promptRequired`, unknown and error answers.

#### Scenario: Steering agent takes the Input at its next step
- **WHEN** a session on the `pi` profile runs on the fake agent, which advertises steering, under a recording propagator that returns `sentry-trace` `T`, a turn is running, and a second Input is delivered
- **THEN** the result is `steered`, the fake receives `_session/steering` with the Input's text before the running prompt returns, with `_meta` holding `sentry-trace` `T` at its top level and `steering.idleBehavior` `promptRequired`, the fake answers `injected`, and one `turn-ended` follows

#### Scenario: Steering stays on after an injected answer
- **WHEN** a session on the `pi` profile runs on the fake agent with steering, a turn is running, and two more Inputs are delivered one after the other
- **THEN** both results are `steered`, the fake receives two `_session/steering` requests and no further `session/prompt`, and no steering-unavailable warning is logged

#### Scenario: Idle answer starts a turn with the Input
- **WHEN** a steering request for a session on the `pi` profile is in flight, the running prompt returns, and the fake answers `promptRequired` with reason `noRunningTurn`
- **THEN** the result is `started`, the fake receives a new `session/prompt` with the Input's text, and a new turn emits its `turn-started`

#### Scenario: Idle answer during a running prompt holds the Input
- **WHEN** a turn of a `pi` session is running, a second Input is delivered, and the agent answers the steering request with `promptRequired` while the adapter's prompt still runs
- **THEN** the result is `steered`, the Input's text is sent in the next `session/prompt` of the same turn when the running prompt returns, one `turn-ended` follows, and a later Input during a turn is sent with `_session/steering` again

#### Scenario: Agent-started turn is not prompted again
- **WHEN** a session on the `pi` profile runs on the fake agent, which answers steering with `startedNewTurn`, a turn is running, and a second Input is delivered
- **THEN** the result is `steered`, the fake receives the Input's text only in `_session/steering` and never in a `session/prompt`, and one `turn-ended` follows

#### Scenario: Agent-started turn on an idle session is delivered once
- **WHEN** a steering request for a `pi` session is in flight, the running prompt returns, and the agent answers `startedNewTurn`
- **THEN** the result is `steered`, subscribers receive a `warning` update and no further `turn-started`, no `session/prompt` carries the Input's text, and a later Input during a turn is sent with `_session/steering` again

#### Scenario: Unknown steering answer holds Inputs
- **WHEN** the fake answers steering with `{"outcome": "steered"}` during a turn of a `pi` session, and two Inputs are delivered
- **THEN** the fake receives one `_session/steering`, both Inputs are sent in the next `session/prompt` when the running prompt returns, and a warning that steering is unavailable is logged

#### Scenario: Steering error answer holds Inputs
- **WHEN** the agent answers a steering request with JSON-RPC error `-32602` during a turn of a `pi` session, and two Inputs are delivered
- **THEN** both Inputs are sent in the next `session/prompt` when the running prompt returns, and a warning that steering is unavailable is logged with code `-32602`

#### Scenario: Agent without steering gets the Input at the turn boundary
- **WHEN** the fake does not advertise steering, a turn is running, and two Inputs are delivered
- **THEN** both results are `steered`, the fake receives one further `session/prompt` with both texts right after the first prompt returns, and subscribers receive one `turn-started` and one `turn-ended` with the usage of both prompts

#### Scenario: Recorded pi-acp exchange decodes
- **WHEN** the recorded pi-acp steering exchange is decoded: the `initialize` answer, an `injected` answer and a `promptRequired` answer with reason `noRunningTurn`
- **THEN** the agent advertises steering and the answers decode to `steered` and prompt-required without a protocol error

#### Scenario: Recorded exchange matches pi-acp
- **WHEN** the recorded steering requests are sent to `crates/pi-acp` driven by its fake pi, one during a turn and one while idle
- **THEN** pi-acp answers exactly the recorded `injected` and `promptRequired` answers

### Requirement: Trace propagation to the agent
Every `session/prompt` and `_session/steering` request SHALL carry, at the top level of its `_meta`, the trace values the daemon's trace propagator returns for the active span, and none when it returns nothing.

#### Scenario: Prompt continues the daemon trace
- **WHEN** a turn is started under a span with a recording propagator that returns `sentry-trace` `T` and `baggage` `B`
- **THEN** the fake agent receives `session/prompt` with `_meta` holding `sentry-trace` `T` and `baggage` `B`

#### Scenario: Telemetry off sends no trace keys
- **WHEN** a turn is started with the no-op propagator
- **THEN** the `session/prompt` `_meta` holds no `sentry-trace` or `baggage`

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

### Requirement: Agent session updates over ACP
The adapter SHALL map agent message chunks to `message`, tool calls and their updates to `tool-call` with status `started`, `completed` or `failed`, a `completed` or `failed` one with the call's text content as its output and a `completed` one also with its diffs (for each of the two, the last update of the call that carried any), the prompt's stop reason to `turn-ended` with reason `completed` (`end_turn`; `max_tokens` and `max_turn_requests` also add a `warning` update naming the stop reason), `interrupted` (`cancelled`, or any stop reason once the turn was interrupted) or `failed` (`refusal` or an error), and the end of the agent process to `exited`. Usage SHALL be read from the prompt response's `usage` or, for the `pi` profile, from `_meta.piAcp.usage`, and missing fields SHALL count as 0.

#### Scenario: pi usage is read from its metadata
- **WHEN** a `pi` turn ends with `_meta.piAcp.usage` `{ inputTokens: 150, outputTokens: 30, cachedReadTokens: 120, cachedWriteTokens: 5 }`
- **THEN** its `turn-ended` usage is input 150, output 30, cache read 120, cache write 5

#### Scenario: Agent process dies
- **WHEN** the fake agent process exits during a turn
- **THEN** subscribers receive `turn-ended` with reason `failed`, then `exited`

#### Scenario: Diff and output are mapped
- **WHEN** the fake agent sends a tool call, an update with a diff of `/w/a.ts` and text `wrote 3 lines`, and a `completed` update without content
- **THEN** subscribers receive `started` without diffs, then `completed` with that diff and output

#### Scenario: Failed call reports no diff
- **WHEN** the fake agent sends a tool call with a diff and then a `failed` update with text `no match`
- **THEN** subscribers receive `failed` with output `no match` and no diff

### Requirement: Session reattach
Resuming a session SHALL start a new agent process and reattach to the stored agent session id with `session/resume` when the agent advertises it, otherwise with `session/load`, with fresh MCP servers and the profile's metadata, and SHALL then select model and effort as at creation. Updates that `session/load` replays MUST NOT reach subscribers. An agent that supports neither MUST fail the resume with `unavailable`.

#### Scenario: Load replay is not reported
- **WHEN** the fake supports only `session/load` and replays two messages while loading
- **THEN** the resume succeeds and subscribers receive no `message` update from the replay

### Requirement: Opening a session
Opening a session SHALL take the project, the subject (a change or a Shaping), the role, the working directory, the work the decider rules take (the `Work` input of the `decider-rules` session rules: kind, phase, areas, difficulty, tags, files, fix round, persona, risk), an optional phase kind, an optional pack version and phase, the change's priority (for a change subject), an optional work brief (the object built by the `decider-rules` work brief), and for a subagent an optional session id chosen by the caller, an optional session it follows, unit id, attempt number, list of tried models and pinned effort with an optional pinned model, and SHALL return the session id at once in state `pending`. The pool SHALL number the main and Shaping sessions of a subject from 1, and no number SHALL be used twice. Opening a main or Shaping session for a subject that has one MUST return the holder of that role. Opening again with a stored session id MUST return that session. Orchestrator sessions MUST be refused with `invalid-role`. The pool SHALL store the work brief with the session, bounded as the `decider-rules` work brief bounds it, and a session opened without one SHALL have none. A pending session SHALL be launched when the slots allow it; stopping a pending session SHALL close it without creating an agent session.

#### Scenario: Open is idempotent per generation
- **WHEN** the main session of change `c1` is opened twice, concurrently
- **THEN** both calls return the same session id and one session of generation 1 is stored

#### Scenario: Orchestrator is refused
- **WHEN** a session with role `orchestrator` is opened
- **THEN** the result is an error with code `invalid-role`

#### Scenario: Brief is stored bounded
- **WHEN** a session is opened with a work brief whose summary is 6000 characters
- **THEN** the stored session holds the brief with its summary cut to the work brief bound and `truncated: true`

#### Scenario: Caller chooses the id
- **WHEN** a reviewer session is opened twice with id `s-77`
- **THEN** both calls return `s-77` and one session is stored

### Requirement: Session decision
Launching a session SHALL ask the global decider list for model and effort with the eligible candidates of the session's role, each with the efforts its model offers, the efforts the candidates offer, the project's mode, frontier switch and `emptyTier`, the eligible models without a free slot, the app setting `reviewerIndependence` read from the app settings for this decision, the session's work brief when it has one, its work facts (difficulty, files, fix round, persona, risk and priority, each when the work has it), the attempt number and tried models the session was opened with (1 and none when absent), the session's risk signals of "Session risk signals", and a rules fallback computed by the `decider-rules` session rules from the same candidates and the same `reviewerIndependence` value, with the work marked risky when any risk signal is present. The setting SHALL be read at each launch decision, not once at start, so a change applies to the next decision; a session already created MUST keep its model. When reading the setting fails, the launch SHALL use `reviewerIndependence` `false` and log a warning naming the failure. For the roles `shaping`, `scout`, `reviewer` and `verifier`, a candidate whose agent's profile has read-only enforcement `none` MUST NOT be eligible; the first launch attempt that leaves such candidates out SHALL add one `warning` activity row naming each agent left out, and later attempts of the same session SHALL NOT repeat it. For these roles no candidate is eligible while the sandbox check of the `session-sandbox` capability fails; the first launch attempt that meets the failure SHALL add one `warning` activity row with the check's reason, and later attempts of the same session SHALL NOT repeat it. The candidates of an implementer's fix round 4 SHALL be those of "Round four candidates". Model and effort SHALL come only from the decider list or its rules fallback, or from a pin as "Pinned launch" defines, and the model MUST NOT change for the life of the session. The chosen effort MUST be clamped to the model's offered efforts. The session SHALL store the id of the decision record that chose its model and effort, and a launch waiting for a slot SHALL ask the decider list once, except as "Waiting launch checks its model" defines. A launch without any eligible candidate SHALL stay `pending`.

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

#### Scenario: Next decision uses the changed independence setting
- **WHEN** a reviewer session is launched with `reviewerIndependence` off, the setting is then changed to on, and a second reviewer session is launched
- **THEN** the first decision request carries `reviewerIndependence` `false`, the second carries `true`, and the first session keeps its model

#### Scenario: Failed setting read counts as off
- **WHEN** a reviewer session is launched while reading `reviewerIndependence` fails
- **THEN** the decision request carries `reviewerIndependence` `false`, the session is created, and a warning is logged

#### Scenario: Rules fallback honours the setting
- **WHEN** every decider entry times out, `reviewerIndependence` is on, and a reviewer session is launched whose best candidate is the implementer's model while another free candidate of the same tier exists
- **THEN** the session is created on the other candidate

#### Scenario: Launch request carries the brief and facts
- **WHEN** an implementer session with a work brief, difficulty `high`, two files and fix round 1 is launched
- **THEN** the session request sent to the decider list holds that brief, difficulty `high`, the two files and fix round 1

#### Scenario: Each candidate carries its own efforts
- **WHEN** a session is launched with candidate A offering `low` and `high` and candidate B offering `medium` and `xhigh`
- **THEN** the session request lists A with efforts `low` and `high`, B with `medium` and `xhigh`, and offers exactly the efforts `low`, `medium`, `high` and `xhigh`

#### Scenario: Launch without a brief
- **WHEN** a session opened without a work brief is launched
- **THEN** the session request holds no brief and the launch proceeds as before

#### Scenario: Launch sends the derived signal
- **WHEN** the main session of a change whose plan holds an active inline unit with file `db/migrations/002_add.ts` is launched
- **THEN** the decision context sent to the decider list holds the risk signal `migration`

#### Scenario: Rules fallback sees the risk
- **WHEN** every decider entry times out for the launch of an implementer session of difficulty `low` whose files derive the risk signal `migration`, on a model offering `low` to `xhigh`
- **THEN** the session is created with effort `high` by rule `risk-floor`

#### Scenario: Host without a sandbox keeps a reviewer pending
- **WHEN** a reviewer session is launched while the sandbox check fails with reason `nono is not installed`, the launch is retried and fails the same way, and the check then passes at a third attempt
- **THEN** the session stays `pending` through the first two attempts with exactly one warning holding that reason, the decider list is not asked, and the session is created at the third

#### Scenario: Host without a sandbox still runs writing roles
- **WHEN** an implementer session is launched while the sandbox check fails
- **THEN** the session is created and no warning is added

#### Scenario: Attempt history is sent
- **WHEN** an implementer session opened with attempt 4 and tried models `[model-a]` is launched
- **THEN** the session request holds attempt 4 and tried models `[model-a]`

#### Scenario: Missing tier does not stop a launch
- **WHEN** a scout session, whose tier by the rules is `basic`, is launched with default settings while every decider entry times out and the pool holds only `broad` and `deep` models
- **THEN** the session is created on the `broad` model

#### Scenario: Busy tier holds the launch
- **WHEN** the same scout is launched while the only `basic` model is busy and a `broad` one is free, and the `basic` slot is then released
- **THEN** the session stays `pending` until then and is created on the `basic` model

### Requirement: Secrets stay out of logs
The pool and the adapter MUST NOT write a resolved MCP environment value, header value or session token to any log entry, span attribute or activity row; they SHALL name servers only. In text an agent sends, they are removed as "Secrets are removed from activity" defines, which leaves values shorter than 8 characters alone.

#### Scenario: Secret variable is not logged
- **WHEN** a session is launched with a stdio server whose variable `TOKEN` resolves to `s3cret-variable` and an HTTP server whose header resolves to `h3ader-value`, and a tool call outputs both and the session token, under a recording logger at level `debug` and a recording tracer
- **THEN** no log entry, span attribute or activity row contains `s3cret-variable`, `h3ader-value` or the session token

### Requirement: Slot use
A session SHALL hold a slot of the slot ledger while it is starting or a turn runs, and SHALL release it when the turn ends or the session closes or fails. Waking an idle session SHALL acquire a slot with purpose `user-wake` when the waking Input is an `instruction` or an `answer`, and `work` otherwise; a launch SHALL acquire purpose `work`. A request that finds no free slot SHALL wait. When a slot frees, the pool SHALL finish work in progress before starting new work (owner decision 2026-12-13), serving waiting requests by tier: tier 1, every wake and every launch for a change or Shaping whose main or Shaping session is live; tier 2, the launch of a main session with a generation above 1 (a replacement or re-open); tier 3, the launch of the first main session of a change and of a new Shaping session, and the launch of a subagent whose change or Shaping has no live main or Shaping session. A Shaping session with a generation above 1 counts as tier 2. Within a tier the order SHALL be the subject's priority (`urgent`, `high`, `normal`, `low`; a Shaping counts as `normal`), then the subject's start (the creation of its first main or Shaping session, earlier first), then, for wakes, a warm cache (last turn ended less than 30 minutes ago) first, then the oldest request, then the session id. A launch for a paused change MUST NOT be served until the change is resumed. The pool SHALL keep each session's priority and paused flag from the `change.priority-changed`, `change.paused` and `change.resumed` events, so the order needs no other lookup and survives a restart. A session opened or reopened for a subject SHALL start with the priority (unless the open request gives one) and paused flag of that subject's latest stored session.

#### Scenario: Wake goes before a launch
- **WHEN** `totalSessions` is 1, one turn runs, a scout launch waits, and then a `signal` is enqueued for another idle session, and the running turn ends
- **THEN** the idle session is woken before the scout is launched

#### Scenario: User Input uses the reserved slot
- **WHEN** `totalSessions` is 1, one turn runs, and the user's `instruction` is enqueued for another idle session
- **THEN** that session is woken at once

#### Scenario: Warm cache goes first
- **WHEN** two idle sessions of the same change wait for a wake, the first's last turn ended 40 minutes ago and the second's 5 minutes ago, and a slot frees
- **THEN** the second session is woken first

#### Scenario: Running change goes before a new change
- **WHEN** both slots are held, and a reviewer launch of running change X (started 09:00), an implementer launch of running change Z (started 09:30), a replacement main session of change W (generation 2) and the first main session of new change Y wait, and slots free one at a time
- **THEN** they are served in the order X reviewer, Z implementer, W main, Y main

#### Scenario: Priority orders a tier
- **WHEN** launches of running changes A (`normal`, started 09:00) and B (`urgent`, started 10:00) wait and a slot frees
- **THEN** B's launch is served first

#### Scenario: Paused change waits
- **WHEN** a subagent launch of change X waits, X is paused, a slot frees, and X is later resumed
- **THEN** the launch is not served while X is paused and is served after `change.resumed`

#### Scenario: Priority change reaches waiting sessions
- **WHEN** launches of running changes A (`normal`) and B (`normal`, started later) wait, `change.priority-changed` sets B to `high`, and a slot frees
- **THEN** B's launch is served first

### Requirement: Input delivery through the pool
Enqueueing an Input for a pool session SHALL store it through the Input queue and then schedule delivery to that session with waking allowed, unless the session waits after an interrupt; the pool SHALL watch every live session so reads are recorded. The pool SHALL accept an optional effort trigger with an Input, its kind (one of the effort trigger kinds of `decider-system-one`: `phase`, `gate`, `answer`, `chat`, `instruction`, `ci-failed` or `review-comment`) and an id unique within the session, and record it with the Input; the application code that produces such an Input passes it. Triggers recorded before this change as milestones SHALL keep their kind, id and outcome. The composition root SHALL bind the `InputSink` port of `@livespec/changes` and the `RequestInputs` port of `@livespec/requests` so that an Input with a trigger is enqueued through `SessionPool.enqueue` with that trigger, and an Input without one is stored through the Input queue as before; the phase entry (`phase`), gate decision (`gate`) and Stuck or scope-decision answer (`answer`) milestones thus reach the main or Shaping session through the pool. A refusal of the pool SHALL be returned to the port as its failure.

#### Scenario: Input reaches a running session at its next step
- **WHEN** a turn of a pool session on the `pi` profile runs on the fake ACP agent with steering, and a `signal` is enqueued for it
- **THEN** the fake receives the signal's text through `_session/steering` before the turn ends, and the Input is `delivered`, then `read` when the turn completes

#### Scenario: Trigger is recorded with the Input
- **WHEN** an `instruction` Input is enqueued with trigger kind `chat` and id `chat:m-1`
- **THEN** the pool stores the trigger `chat` `chat:m-1` for that Input with no outcome

#### Scenario: Phase entry reaches the pool as a milestone
- **WHEN** the composed changes service moves a started change from `plan` to `build` on an unflagged model whose main session is idle
- **THEN** the pool stores the trigger `phase` `change:<id>:phase:build:1` with the phase entry Input, and one effort request is made for it before the Input is delivered

#### Scenario: Repeated phase entry asks once
- **WHEN** the same phase entry Input with its `phase` trigger is enqueued twice through the composed `InputSink`
- **THEN** one Input and one trigger are stored, and one effort request is made

#### Scenario: Input without a trigger keeps the queue path
- **WHEN** the composed `InputSink` enqueues the context Input, which has no trigger
- **THEN** the Input is stored in the Input queue, `SessionPool.enqueue` is not called, and no trigger is stored

#### Scenario: Pool refusal is the port's failure
- **WHEN** the composed `RequestInputs` enqueues a milestone Input for a session the pool does not know
- **THEN** the port answers `session-not-found` and the requests service logs it without refusing the answer

#### Scenario: Gate answer reaches the pool as a milestone
- **WHEN** the user approves a Define gate asked by a main session through the composed requests service, and the effects run
- **THEN** the pool stores the trigger `gate` with the `answer` Input

#### Scenario: Stuck answer reaches the pool as a milestone
- **WHEN** the user answers a Stuck request raised for a change whose main session is a pool session, and the effects run
- **THEN** the pool stores the trigger `answer` with the `answer` Input

### Requirement: Effort changes at milestones
For a main or Shaping session whose model is not flagged `effort-change-breaks-cache`:
- A milestone Input (trigger kind `phase`, `gate` or `answer`) SHALL be held until no turn of the session runs and the session does not wait after an interrupt. The pool SHALL then ask the decider list for an effort once for the milestone together with every undecided non-milestone trigger of the session, send the new effort to the agent session only when it differs from the current one, store it, and only then deliver the milestone Input. When a batch decision of the session is running, the milestone decision SHALL wait for it first.
- An Input with any other trigger kind SHALL be delivered as any Input, without waiting. A step is one stretch of agent work between two step boundaries; a step boundary is a tool call of the session that completes or fails, or the end of a turn. A trigger whose Input reaches an idle session is decided at the first step boundary of the turn that Input starts. At the next step boundary of the session, the pool SHALL ask the decider list once for all undecided non-milestone triggers of the session, in enqueue order (the trigger order of `decider-system-one`), without delaying the delivery of other Inputs, and send and store the new effort when it differs; on an unflagged model this effort MAY be sent while the turn runs, between steps, without interrupting it. At most one such decision SHALL run per session; triggers that arrive while it runs SHALL wait for the next boundary. A trigger id already decided in the session SHALL be settled with that decision, without a new request.

Every Input without a trigger, every subagent session and every flagged model MUST NOT cause an effort request or change; the triggers of such a session SHALL be settled as kept. When the decision fails, the current effort SHALL be kept and the Input delivered. Each trigger SHALL be stored with its outcome and with the id of its decision record when one was made. Non-milestone triggers still undecided after a restart SHALL be decided at the first step boundary after the resume; an undecided milestone keeps its hold and is decided as above. The fix-loop round-5 level is not a pool trigger; it is set by "Fix round effort", also on a subagent session and a flagged model. After a sent effort change, a turn whose cache read is 0 following a turn whose cache read was above 0 SHALL be reported to the model pools as a cache loss.

#### Scenario: Milestone waits for the turn boundary
- **WHEN** a main session's turn runs on an unflagged model with effort `medium`, a phase milestone is enqueued, the decider answers `high`, and the turn ends
- **THEN** the agent receives the effort `high` after the turn ends and before the milestone's prompt

#### Scenario: Flagged model is never changed
- **WHEN** a gate milestone is enqueued for a main session whose model is flagged `effort-change-breaks-cache`
- **THEN** no effort request is made, no effort is sent, and the milestone is delivered at once

#### Scenario: Chat message never asks
- **WHEN** a user `instruction` without a trigger is enqueued for a main session on an unflagged model
- **THEN** no effort request is made

#### Scenario: Chat trigger is delivered at once and decided at the step boundary
- **WHEN** a main session's turn runs on an unflagged model with effort `medium`, an `instruction` with trigger `chat` is enqueued, a tool call then completes, and the decider answers `high`
- **THEN** the Input is steered into the turn before the decision, one effort request is made after the tool call completes, and the agent receives the effort `high` without the turn being interrupted

#### Scenario: Triggers of one step make one request
- **WHEN** a `chat`, a `review-comment` and a `ci-failed` trigger are enqueued during one step of a running main session, and the step ends
- **THEN** one effort request is made, carrying the three triggers

#### Scenario: Triggers during a running decision wait for the next boundary
- **WHEN** a batch decision is running and a `ci-failed` trigger is enqueued, and the batch decision then ends
- **THEN** no second request runs until the next step boundary, where one request carries only the `ci-failed` trigger

#### Scenario: Milestone absorbs pending triggers
- **WHEN** a `chat` trigger is undecided and a phase milestone is enqueued, and the turn ends
- **THEN** one effort request carries the `phase` and `chat` triggers, and both are stored with that decision's record id

#### Scenario: Idle session decides at the first boundary of its turn
- **WHEN** an `instruction` with trigger `chat` is enqueued for an idle main session on an unflagged model, and the turn it starts completes its first tool call
- **THEN** the Input starts the turn at once, and one effort request is made after that tool call

#### Scenario: Failed batch keeps the effort
- **WHEN** every decider entry times out for a batch of a `chat` trigger
- **THEN** the Input was already delivered, no effort is sent, the trigger is stored as kept, and no later boundary asks for it again

#### Scenario: Subagent triggers are settled as kept
- **WHEN** an Input with trigger `ci-failed` is enqueued for a subagent session and a step boundary follows
- **THEN** no effort request is made and the trigger is stored as kept

#### Scenario: Repeated trigger id makes no request
- **WHEN** two Inputs carry the trigger `review-comment` `rc-1` in two steps of one main session
- **THEN** one effort request is made, and the second trigger is stored with the first decision's record id

#### Scenario: Undecided trigger after a restart
- **WHEN** a main session restarts with an undecided `chat` trigger and its first step boundary after the resume follows
- **THEN** one effort request carries that trigger

#### Scenario: Same effort sends nothing
- **WHEN** the decider answers the current effort for a milestone or for a batch
- **THEN** no effort is sent to the agent session

#### Scenario: Cache loss is measured
- **WHEN** an effort change is sent and the next turn reports cache read 0 after a turn with cache read 500
- **THEN** the model pools record a cache loss for the session's model

### Requirement: Usage capture
Every turn end SHALL record one usage record with the session's project, change or Shaping, unit when it was opened for one, session, role, phase kind when known, agent, model, tier, effort, the turn's token usage and its duration.

#### Scenario: Turn records usage
- **WHEN** a main session's turn ends with input 100 and cache read 80 after 2 seconds
- **THEN** one usage record with those tokens, duration 2000 ms, role `main` and the session's model is stored

#### Scenario: Implementer usage names its unit
- **WHEN** a turn of an implementer session opened for unit `u-1` ends
- **THEN** its usage record carries unit `u-1`

### Requirement: Session lifecycle states and events
A pool session SHALL be in one of the states `pending`, `starting`, `idle`, `running`, `resting`, `closed` or `failed`. Creating its agent session SHALL publish `session.created` with the role, model and effort. Closing it SHALL publish `session.ended` with reason `closed`, an agent process that ends while the session is not closing SHALL make it `failed` and publish `session.ended` with reason `exited`, and a failed creation SHALL make it `failed` and publish `session.ended` with reason `failed`. Storing a session and every stored state change SHALL publish `session.state-changed` with the new state and the session's change or Shaping; the end of a wait after an interrupt and a changed effort SHALL publish it with the unchanged state. The live states are `starting`, `idle` and `running`; leaving a live state MUST revoke the session token and release any slot.

#### Scenario: Created and failed sessions publish events
- **WHEN** one session is created and another's launch fails because the agent cannot start
- **THEN** `session.created` with role, model and effort is published for the first, and `session.ended` with reason `failed` for the second

#### Scenario: Agent exits
- **WHEN** a running session's agent process exits on its own
- **THEN** the session is `failed`, `session.ended` with reason `exited` is published, and its token resolves to nothing

#### Scenario: Turn start and end publish the state
- **WHEN** a main session of change `c1` is opened, launched, takes an Input and finishes its turn
- **THEN** `session.state-changed` events with `changeId` `c1` and states `pending`, `starting`, `idle`, `running` and `idle` are published in that order

### Requirement: Interrupt and stop
Interrupting a main session SHALL cancel its running turn and close every running subagent session of the same change; its unread Inputs MUST stay queued or delivered until "Waiting after an interrupt" lets them through, and an interrupt MUST NOT count as a failed attempt. Interrupting a session with no running turn SHALL do nothing and succeed. Stopping a session SHALL close its agent session if one exists, revoke its token, release its slot and make it `closed`; stopping a closed or failed session SHALL do nothing. When the agent has not let the stop go on 10 seconds after it was asked for, its process SHALL be ended, and the stop SHALL finish the same way; an agent that answers within that time MUST NOT be killed for its answer being late. An interrupt alone MUST NOT end an agent. Stopping a session whose agent is still starting, or disposing the pool, SHALL end that agent and MUST NOT wait for its answer; the stopped session becomes `closed`, and a disposed pool leaves the stored state as it is. Inputs held by the adapter for a turn boundary when the turn is interrupted SHALL be sent with the next turn. Interrupting any session but a main session MUST NOT start a wait.

#### Scenario: Interrupt stops subagents
- **WHEN** a change's main session and an implementer session of the same change are running and the main session is interrupted
- **THEN** the main turn ends `interrupted`, the implementer session is `closed`, and the main session is `idle`

#### Scenario: Token is refused after close
- **WHEN** a session is stopped and its former bearer token is sent to `POST /mcp`
- **THEN** the endpoint answers 401

#### Scenario: Held Input survives an interrupt
- **WHEN** an Input is held by an agent without steering and the turn is interrupted, and an `instruction` then wakes the session
- **THEN** the next prompt carries the held Input's text before the new one

#### Scenario: Stopping a pending session
- **WHEN** a session waiting for a slot is stopped
- **THEN** it is `closed` and no agent session is created for it

#### Scenario: Stopped session refuses Inputs
- **WHEN** a session is stopped and an Input is then enqueued for it
- **THEN** the Input stays `queued` and the agent receives nothing

#### Scenario: Stop while the agent is starting
- **WHEN** a session is stopped while its agent has not answered `session/new`
- **THEN** the stop finishes without that answer, the agent process is gone, the session is `closed`, and `session.ended` is published once

#### Scenario: Dispose while the agent is starting
- **WHEN** the pool is disposed while an agent has not answered
- **THEN** the disposal finishes without that answer and the stored session keeps its state

#### Scenario: Stop of a hung agent
- **WHEN** a session's agent never answers a steering request, the session is stopped and 10 seconds pass
- **THEN** the session is `closed`, `session.ended` with reason `closed` is published once, its process is gone and its slot is free

#### Scenario: Slow agent is not killed
- **WHEN** an agent answers a steering request 9 seconds after its session was asked to stop
- **THEN** the session is closed in the usual way, without its process being ended from outside

#### Scenario: Interrupt of a hung agent
- **WHEN** a session whose agent never answers is interrupted and 10 seconds pass
- **THEN** its agent process still runs and the session has not ended

### Requirement: Main sessions for changes
The pool SHALL implement the `MainSessions` port: every operation names the change, never a session. `open` opens the main session, or answers the one the change has, replacing it when it has ended; `current` answers the holder; `replace` stores the next generation, closes every other main session of the change that has not ended, moves their unread Inputs to the new one and enqueues a handoff `signal` with key `session:<new id>:handoff` naming the previous session; `replaceEnded` does the same only when the holder has ended, and otherwise answers the holder; `interrupt` interrupts the holder; and `close` stops every main session of the change that has not ended. A replacement SHALL be stored before the previous session is closed, replacements of one change SHALL run one after the other, and a `replace` asked for while another `replace` runs MUST answer the session of that one. With an agent that hangs, `replace` SHALL finish within the bound of "Interrupt and stop". Failures SHALL answer `unavailable`. The main session SHALL be opened with the work brief of its change (kind `change-main`: the change name, summary, references and notes). A replacement session, and the successor the pool opens for a failed session, SHALL keep the work brief of the session it follows.

#### Scenario: Replace moves unread Inputs
- **WHEN** main session `s-1` has a queued Input and is replaced
- **THEN** the new session holds the Input and a handoff `signal`, `s-1` is `closed` even if its turn was running, and `s-1`'s token resolves to nothing

#### Scenario: Main session carries the change brief
- **WHEN** change `add-login` with summary "Add login", one reference and one note is started
- **THEN** its main session is stored with a work brief holding the name `add-login`, the summary, the reference and the note

#### Scenario: Successor of a failed session keeps the brief
- **WHEN** a main session with a work brief fails and is replaced
- **THEN** the successor holds the same work brief

#### Scenario: Replacement keeps the brief
- **WHEN** main session `s-1` with a work brief is replaced by `s-2`
- **THEN** `s-2` holds the same work brief, and its launch request carries it

#### Scenario: Two replacements at once
- **WHEN** the main session of a change is replaced twice at the same time
- **THEN** both calls answer the same new session, and one session was stored

#### Scenario: App start meets New session
- **WHEN** the user replaced a failed main session by `s-2`, and `replaceEnded` is then called for the change
- **THEN** it answers `s-2` and no session is stored

#### Scenario: Replacing a hung main session
- **WHEN** the agent of main session `s-1` never answers a steering request, an Input is queued, and `s-1` is replaced
- **THEN** once 10 seconds have passed the new session holds the queued Input and `s-1` is `closed`

#### Scenario: Interrupt reaches the successor
- **WHEN** main session `s-1` was replaced by `s-2`, whose turn runs, and the change is interrupted
- **THEN** the turn of `s-2` ends `interrupted`

### Requirement: Resume after restart
When the daemon starts and its MCP origin is known, the pool SHALL resume every stored session that was `idle` or `running`: issue a new token, resume its agent session from the stored agent session id without a preamble, make it `idle`, watch it, requeue its delivered but unread Inputs, and, unless the session waits after an interrupt, deliver its queued Inputs with waking allowed, each Input reaching the agent once. A session whose resume fails SHALL become `failed` and keep its unread Inputs for a replacement. `pending` sessions SHALL wait for slots again. A session that no longer holds its role SHALL become `closed`, not be resumed. A main or Shaping session left `starting` by the previous run SHALL become `failed`, for the app start to replace. For any other session left `starting` the pool SHALL first store its successor and then fail it, so a listener of its `session.ended` already finds the successor; when the successor cannot be stored, the session SHALL still be failed. A session launched since this daemon start MUST NOT be failed, reopened or resumed, as *Scratch sweep at start* of `session-sandbox` says. Disposing the pool MUST stop agent processes without closing their sessions.

#### Scenario: Pending session keeps its pack after a restart
- **WHEN** a session opened with pack version `v1` phase `build` is still `pending` when the pool is disposed, and a new pool recovers and launches it
- **THEN** its skills are prepared with pack version `v1` and phase `build`

#### Scenario: Restart delivers unread Inputs once
- **WHEN** a session has one Input `delivered` but not read and one `queued`, the pool is disposed, and a new pool recovers on the same store with a fresh fake ACP agent
- **THEN** the fake receives `session/resume` for the stored agent session id, then both Inputs exactly once, in order; the token issued at resume resolves to the session's binding and the token of the previous run resolves to nothing

#### Scenario: Failed resume keeps Inputs
- **WHEN** the agent answers the resume with an error
- **THEN** the session is `failed`, `session.ended` with reason `failed` is published, and its unread Inputs are still unread

#### Scenario: Successor stored before the starting session fails
- **WHEN** a scout session is `starting` when the pool is disposed, and a new pool recovers on the same store with a `session.ended` listener that lists the sessions of the scout's task
- **THEN** the listener sees the failed session and a `pending` successor with the same task id

#### Scenario: Starting session fails without a successor
- **WHEN** a session is `starting` when the pool is disposed, and a new pool whose session repository refuses inserts recovers on the same store
- **THEN** the session is `failed` and `session.ended` with reason `failed` is published

#### Scenario: Replaced session is not resumed
- **WHEN** the app stops after the successor of `s-1` was stored and before `s-1` was closed, and starts again
- **THEN** `s-1` is `closed`, its agent was not resumed, and the successor is launched

#### Scenario: Starting main session is failed
- **WHEN** a main session is `starting` when the pool is disposed, and a new pool recovers on the same store
- **THEN** the session is `failed`, its unread Inputs are kept, and the pool itself stored no successor

### Requirement: Session list reads
The pool SHALL list the sessions of a change or of a Shaping in one call, each with the fields of "Session read", reading only the store. It SHALL page a session's activity rows (messages, tool calls, warnings, permission answers and effort changes, each with a sequence number, kind, text and time) after a given sequence number up to a limit, or the newest rows, optionally before a given sequence number, up to a limit, both in ascending order. A tool call row SHALL carry a summary of its detail (each diff's path with its added and removed line counts, the output size and what was cut), and the full detail of one row SHALL be read by its sequence number. Consecutive message updates of one turn SHALL be one row. Each activity change SHALL raise the session's activity version and publish `session.activity` with the version, at most once per 250 ms per session with the latest version last.

#### Scenario: List does not touch the agent
- **WHEN** the sessions of a change with three sessions are listed
- **THEN** one call returns the three sessions with their states and the agent session adapter receives no call

#### Scenario: Activity pages by sequence
- **WHEN** a session has activity rows 1 to 5 and rows after 2 are read with limit 2
- **THEN** rows 3 and 4 are returned

#### Scenario: Activity events are coalesced
- **WHEN** ten message updates of one session arrive within 100 ms
- **THEN** at most two `session.activity` events are published and the last carries the latest version

#### Scenario: Newest rows first page
- **WHEN** a session has activity rows 1 to 5, and the newest rows are read with limit 2, and then before row 4 with limit 2
- **THEN** rows 4 and 5, then rows 2 and 3 are returned

#### Scenario: Detail is read by row
- **WHEN** row 3 is an edit of `a.ts` that added 2 lines and removed 1, and the newest rows and then the detail of row 3 are read
- **THEN** the page's row 3 names `a.ts` with 2 added and 1 removed lines and holds no file text, and the detail holds the diff

### Requirement: Traced pool operations
Each pool command (open, launch, enqueue, interrupt, close, replace, resume) SHALL run in a span named `session_pool.<command>` whose attributes hold only ids, role, agent, model, counts and outcomes; a refused or failed result SHALL set the span attribute `error.code`.

#### Scenario: Failed launch is traced
- **WHEN** a launch fails because the agent cannot be started, under a recording tracer
- **THEN** a span `session_pool.launch` ends with `error.code` set to `unavailable`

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
For the roles `shaping`, `scout`, `reviewer` and `verifier`, a session SHALL be unable to complete a file edit, write, delete or move under a locked path of the `session-sandbox` capability, except in the folders that capability opens, through any tool or shell command of the agent; that capability's sandbox SHALL enforce this for every agent. Work done by a process outside the sandbox, such as a background service the agent talks to, is not covered. In addition, so that the model learns early that it cannot write, an agent whose profile enforces read-only (anything but `none`) SHALL be limited in its built-in tools: `pi` and `pig` by the excluded tools, `claude` by its deny list, `opencode` by permission requests the policy denies with `role-read-only` and records. Writing roles SHALL get no such limit.

#### Scenario: pi reviewer excludes write tools
- **WHEN** a `pi` session is created for role `reviewer` with excluded tools `["edit", "write"]`
- **THEN** `session/new` carries `_meta.piAcp.excludeTools` `["edit", "write"]`

#### Scenario: pig reviewer excludes write tools
- **WHEN** a `pig` session is created for role `reviewer` with excluded tools `["edit", "write"]`
- **THEN** `session/new` carries `_meta.piAcp.excludeTools` `["edit", "write"]`

#### Scenario: Reviewer writes through the shell
- **WHEN** a `reviewer` session's agent runs `printf hi > smoke.txt` through its shell in the real checkout
- **THEN** the command fails and `smoke.txt` does not exist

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
`@livespec/session-pool` SHALL hold one smoke test per profile `pi`, `pig`, `opencode` and `claude` against the real adapter, run only when `SMOKE_<AGENT>_COMMAND` and `SMOKE_<AGENT>_MODEL` are set and the binary resolves, else skipped with the reason (`<AGENT>` is `PI`, `PIG`, `OPENCODE` or `CLAUDE`). Each SHALL create a session in a throwaway git worktree outside every temporary folder the sandbox opens, run a turn, resume on a new adapter, run a turn, check input tokens in usage, and check, with the real sandbox, that a `reviewer` asked to create one file beside the source, one in an opened build folder and one in its scratch folder through the shell leaves only the last two. The `pig` test SHALL also start the adapter with no `node` on its `PATH` and give the first session a stub stdio MCP server whose tool the model is asked to call, and SHALL check that the stub received the call.

#### Scenario: Smoke test without the agent
- **WHEN** the test suite runs without the opt-in variables for `claude`
- **THEN** the `claude` smoke test is reported as skipped and the suite passes

#### Scenario: PiG smoke test without PiG
- **WHEN** the test suite runs without `SMOKE_PIG_COMMAND`
- **THEN** the `pig` smoke test is reported as skipped with the variable named, and the suite passes

#### Scenario: Smoke reviewer cannot write through the shell
- **WHEN** the smoke test of an agent asks a `reviewer` to run a shell command that writes `smoke.txt` into the checkout, `target/out.txt` into its opened build folder and `ran.txt` into the scratch folder
- **THEN** `ran.txt` exists, which shows that the command ran, `target/out.txt` exists, and `smoke.txt` does not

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

### Requirement: Upstream pig-acp runs on the default profile
An agent whose command is the upstream `pig-acp` SHALL get the `default` profile. Launches for the roles `shaping`, `scout`, `reviewer` and `verifier` MUST leave it out of the candidates and record the existing read-only warning naming it, and its sessions MUST get HTTP MCP servers only if it advertises `mcpCapabilities.http`, with each skipped server reported as a warning.

#### Scenario: pig-acp is not offered for a reviewer
- **WHEN** a `reviewer` session is launched and the candidates hold a model of an agent with command `pig-acp` and a model of an agent with command `pi-acp`
- **THEN** only the `pi-acp` model is offered to the decider, and the session records a warning `agent <pig-acp agent id> cannot run read-only roles`

#### Scenario: pig-acp gets no HTTP MCP server
- **WHEN** a session on a `pig-acp` agent that does not advertise `mcpCapabilities.http` is created with a stdio server `docs` and an HTTP server `livespec`
- **THEN** `session/new` carries only `docs`, and subscribers receive a warning naming `livespec`

### Requirement: Session risk signals
The pool SHALL derive a session's risk signals with `decider-rules` › "Risk signals from files" from an implementer work's own files, from the files of a change main session's units that are not dropped and have build mode `inline` (read through an injected port), and from no files otherwise. They SHALL be derived again at each launch and effort decision, never stored, and sent in the decision context instead of an empty list.

#### Scenario: Implementer signals from its files
- **WHEN** an implementer session whose work holds file `db/migrations/004.sql` is launched
- **THEN** the decision context holds the risk signal `migration`

#### Scenario: Main session before a plan
- **WHEN** the main session of a change with no plan is launched
- **THEN** the decision context holds no risk signal

#### Scenario: Subagent units are not counted
- **WHEN** the change's only unit touching `db/migrations/002_add.ts` has build mode `subagent`
- **THEN** the main session's decision context holds no risk signal

#### Scenario: Dropped unit is not counted
- **WHEN** the change's only inline unit touching `schema.sql` is dropped
- **THEN** the main session's decision context holds no risk signal

#### Scenario: Re-decision sees the plan written after Start
- **WHEN** a main session was launched before its plan, the plan then adds an inline unit with file `db/migrations/003.ts`, and a phase milestone is decided
- **THEN** the effort decision context holds the risk signal `migration`

### Requirement: Failed risk file read
A failed read of a session's unit files SHALL count as no files and log a warning, and MUST NOT block or fail the decision.

#### Scenario: Failed unit read does not block
- **WHEN** reading the change's units fails while a main session is launched
- **THEN** the session is decided with no risk signal and a warning is logged

#### Scenario: Failed unit read on a re-decision
- **WHEN** reading the change's units fails while a milestone of a main session is decided
- **THEN** the effort decision is asked with no risk signal and a warning is logged

### Requirement: Shaping session source
The pool package SHALL provide Shaping sessions over the pool that read a Shaping only through a `ShapingSessionSource` port. For a Shaping the port SHALL answer the open request of its Shaping session, the text of its context, the highest sequence number of the sources that context holds, and the sources with their sequence numbers, texts and Input classes, or nothing when the Shaping cannot have a session; on nothing, ensuring MUST open no session and enqueue no Input.

#### Scenario: A source without an answer opens nothing
- **WHEN** the source answers nothing for Shaping `sh-1` and its session is ensured
- **THEN** no session is opened and no Input is enqueued

### Requirement: Ensuring a Shaping session
Ensuring the session of a Shaping SHALL run one at a time per Shaping and MUST open none while a Shaping session of it is `pending`, `starting`, `idle` or `running`. Otherwise it SHALL open the next session from the source's answer, numbered by the pool: generation 1 by opening, at once; a later one by replacing the latest Shaping session, when the failure cap, the replacement delay and the replacement budget allow it, which keeps the work brief and moves the unread Inputs; a replaced session that had failed stays `failed`. Opening a Shaping session that exists already MUST give that session. Ensuring MUST NOT wait for the agent to take an Input.

#### Scenario: Ensuring twice opens one session
- **WHEN** the session of Shaping `sh-1` is ensured twice, concurrently
- **THEN** one Shaping session of generation 1 exists, opened with the source's request

#### Scenario: A failed session is replaced
- **WHEN** Shaping `sh-1`'s generation 1 session finished a turn, has a queued Input, then fails, and its session is ensured after the replacement delay
- **THEN** a generation 2 Shaping session is opened with the same work brief and holds the queued Input, and generation 1 stays `failed`

### Requirement: Shaping session context
After ensuring, the live, pending or opened Shaping session SHALL hold the source's context as an `instruction` with key `shaping:<shaping id>:context:<session id>:<n>`, `n` being the highest sequence number of the sources it holds. It MUST NOT be enqueued when the session already holds a context Input of that Shaping in any state, its own or one moved from a predecessor, so each session gets the context once.

#### Scenario: The context is enqueued once
- **WHEN** the session of Shaping `sh-1` is ensured twice
- **THEN** its Shaping session holds one context `instruction`

#### Scenario: An unread context moves with the replacement
- **WHEN** a Shaping session fails before reading its context and its successor is opened
- **THEN** the successor holds the moved context and no second one

#### Scenario: A read context is not sent again
- **WHEN** the session of `sh-1` has read its context, a source is added, and the session is ensured
- **THEN** the session holds one context Input

### Requirement: Shaping session failure cap
When the newest Shaping sessions of a Shaping form a run of three or more that are `failed` without a finished turn (the run ends at the first session that is not `failed` or finished a turn), ensuring MUST open none and SHALL log an error naming the Shaping and the count, unless the call asks for a retry; a retry SHALL ensure as if the cap were not reached.

#### Scenario: Three failures in a row stop the replacements
- **WHEN** Shaping `sh-1` has three Shaping sessions in a row that failed without finishing a turn, and its session is ensured
- **THEN** no session is opened and an error naming `sh-1` and the count 3 is logged

#### Scenario: A retry passes the cap once
- **WHEN** the same Shaping's session is ensured with a retry
- **THEN** generation 4 is opened

### Requirement: Closing a Shaping's sessions
Closing the sessions of a Shaping SHALL stop every session of that Shaping, of any role, that is `pending`, `starting`, `idle` or `running`; a failure to stop one SHALL be logged and MUST NOT stop the others.

#### Scenario: Closing stops the Shaping session and its scouts
- **WHEN** Shaping `sh-1` has a running Shaping session, a running scout and a closed scout, and its sessions are closed
- **THEN** the Shaping session and the running scout are `closed` and the closed scout is unchanged

#### Scenario: A failed stop does not stop the others
- **WHEN** Shaping `sh-1` has a running Shaping session and a running scout, stopping the Shaping session throws, and its sessions are closed
- **THEN** the scout is `closed` and one warning names the Shaping session

### Requirement: Effort request work context
Each effort request of the pool SHALL carry the session's role, current phase kind, stored work brief, work facts (from its stored work and priority, as at launch), risk signals and events since its creation. A change session's current phase kind SHALL be read through the change progress port at request time; a Shaping session, or a change with no current phase, SHALL send the stored phase kind without a warning.

#### Scenario: Milestone request carries the launch brief
- **WHEN** a change main session launched with work brief `B` in phase `define` receives a phase milestone after its change entered `build`
- **THEN** the effort request holds the same brief `B` as the launch request, role `main` and phase kind `build`

### Requirement: Effort request events
The pool SHALL send as `input` events the session's delivered Inputs (class, text, enqueue instant), except its context Input and the Inputs of the triggers it sends. A change session SHALL also send `attempt` and `review` events (round and outcome or findings) since its creation, from the change progress port. After those exclusions, Inputs and outcomes SHALL each send at most their latest 20 events. Every session SHALL also send as `turn` events at most its latest 5 recorded turns, the running one included, each with its state, its finished and failed tool calls and the instant of its last recorded change. A turn with no finished tool call SHALL be left out and SHALL NOT count toward the 5. The events SHALL be marked as cut when a bound of 20 or 5 left some out. A `turn` event MUST carry nothing else: no text the agent wrote, no name, title, argument, path or output of a tool, and no text of a warning or permission.

#### Scenario: Inputs are sent without the context and the batch
- **WHEN** a main session received its context Input, an `instruction` "keep the API stable", a queued undelivered `signal` and then a `chat`-triggered `instruction`, and that `chat` batch is decided
- **THEN** the effort request's `input` events hold only "keep the API stable"

#### Scenario: Outcomes since creation are sent
- **WHEN** a main session created at 10:00 of a change with a red attempt at 09:50, a red attempt at 10:20 (round 1) and a review with 3 findings at 10:30 receives a `ci-failed` trigger
- **THEN** the effort request's events hold the 10:20 attempt and the review with 3 findings, and not the 09:50 attempt

#### Scenario: Shaping session sends Inputs and no outcomes
- **WHEN** a `chat` batch of a Shaping session that received its context Input (key `shaping:<id>:context:<session id>:<n>`) and then one `answer`, and in which no tool call finished, is decided
- **THEN** the change progress port is not called, the request holds the stored phase kind, and its events hold that `answer` only

#### Scenario: Sources are bounded with a flag
- **WHEN** a main session's change has 25 unit attempts since the session's creation and a milestone is decided
- **THEN** the effort request holds the latest 20 attempts, each with its round and outcome, marked as cut

#### Scenario: Excluded Inputs do not count toward the bound
- **WHEN** a main session received its context Input and 20 other delivered Inputs, and a batch is decided whose trigger Input is one more delivered Input
- **THEN** the effort request holds the 20 other Inputs as `input` events and is not marked as cut

#### Scenario: Repeated tool failures reach the next re-decision
- **WHEN** a main session ends a turn in which 5 tool calls failed and 1 completed, and its next `chat` batch is decided
- **THEN** the effort request's events hold a `turn` with state `completed`, 6 finished tool calls and 5 failed

#### Scenario: The failure that leads to the decision is counted
- **WHEN** a `chat` trigger is undecided in a running turn with 2 failed tool calls, and a third tool call fails
- **THEN** the effort request made at that boundary holds a `turn` with state `running`, 3 finished tool calls and 3 failed

#### Scenario: Only the latest turns are sent
- **WHEN** a main session with 7 ended turns, each with a finished tool call, followed by one turn without one, has a batch decided
- **THEN** the effort request holds the latest 5 of the 7 turns as `turn` events and is marked as cut

#### Scenario: Tool data and agent text are not sent
- **WHEN** a tool call titled `curl -H 'X-Key: abc' https://example.com` with argument, path and output texts of its own fails, the agent writes a message, a warning and a denied permission are recorded in the same turn, and the next batch is decided
- **THEN** the effort request counts the failed call and holds none of these texts

#### Scenario: Session without recorded turns
- **WHEN** a session whose turns all ended before turns were recorded has a batch decided
- **THEN** the effort request holds its other events and no `turn` event, and no warning is logged

#### Scenario: Shaping session sends its turns
- **WHEN** a `chat` batch of a Shaping session whose last turn had 2 failed tool calls is decided
- **THEN** the effort request holds a `turn` with 2 finished tool calls and 2 failed

### Requirement: Failed work context read
The phase, outcome, Input and turn reads of an effort request SHALL run in parallel, so they add at most 2 seconds together. A read that fails, or does not answer within 2 seconds, SHALL count as failed and its late answer SHALL be ignored: the request SHALL send the stored phase kind, or none of that source's events, log a warning naming the part and the error name (`timeout` for a late read), and the decision SHALL proceed.

#### Scenario: Failed progress read keeps the decision
- **WHEN** the change progress port fails while a milestone of a main session opened in phase `plan` is decided
- **THEN** the effort request holds phase kind `plan`, its `input` events and no attempt or review, a warning is logged, and the milestone is delivered after the decision

#### Scenario: Hanging progress read is a failure
- **WHEN** the change progress port does not answer within 2 seconds while a `chat` batch of a main session is decided
- **THEN** the effort request is sent with the stored phase kind and no attempt or review, and a warning naming `timeout` is logged

#### Scenario: Failed Input read keeps the decision
- **WHEN** reading the session's Inputs fails while a milestone of a main session is decided
- **THEN** the effort request holds its attempt and review events and no `input` event, a warning naming the Input part is logged, and the decision is made

#### Scenario: Failed turn read keeps the decision
- **WHEN** reading the session's turns fails while a milestone of a main session is decided
- **THEN** the effort request holds its other events and no `turn` event, a warning naming the turn part is logged, and the decision is made

### Requirement: Later sources of a Shaping session
After ensuring and enqueueing the context, the pool SHALL enqueue to the Shaping's live, pending or opened session every source the port answers with a sequence number above the one the session's context covers, in sequence order, each with the source's text and class and with key `shaping:<shaping id>:source:<sequence number>`. A repeated ensure or a replacement MUST NOT enqueue a source again.

#### Scenario: Added source reaches the live session once
- **WHEN** the session of Shaping `sh-1` holds a context covering sources up to 2, source 3 is added, and the session is ensured twice
- **THEN** the session holds one Input for source 3 and none for sources 1 and 2

#### Scenario: Sources in the first context are not repeated
- **WHEN** a Shaping with two sources gets its session
- **THEN** the session holds the context Input and no source Input

#### Scenario: Unread source moves with the replacement
- **WHEN** a session holds an unread context covering source 1 and an unread Input for source 2, fails, and its successor is opened
- **THEN** the successor holds the moved context and one Input for source 2

#### Scenario: Replacement after a read context
- **WHEN** a session read its context and its Input for source 2, then fails, and its successor is opened
- **THEN** the successor holds a new context covering source 2 and no Input for source 2

#### Scenario: Context written before sources were numbered
- **WHEN** a live session holds a context with key `shaping:sh-1:context:<session id>` without a number, and its session is ensured
- **THEN** no second context is enqueued and every source is enqueued once

### Requirement: Failed source delivery
While the session holds no context Input, because enqueueing it failed, it MUST enqueue no source. A failure to enqueue one SHALL be logged by ids and code only.

#### Scenario: Failed context holds the sources back
- **WHEN** enqueueing the context fails, and the session is ensured again with the queue working
- **THEN** after the first ensure the session holds no source Input, and after the second it holds the context

### Requirement: Enqueue without waiting for the agent
`SessionPool.enqueue` SHALL accept a delivery option, `awaited` (the default) or `background`. With `background` it SHALL return once the Input and its trigger are stored, without waiting for the delivery or the agent; refusals are the same, and the delivery SHALL be scheduled as for `awaited`. A failed background delivery MUST be logged and MUST NOT reject anything.

#### Scenario: Hung agent does not hold a background enqueue
- **WHEN** a turn of a main session on a model flagged `effort-change-breaks-cache` runs, its agent never answers the delivery request, and an `answer` with a trigger is enqueued with `background`
- **THEN** the call returns the stored Input, and its trigger is stored

#### Scenario: Background Input is delivered once
- **WHEN** an `answer` is enqueued with `background` for an idle session
- **THEN** the agent receives it once

#### Scenario: Background enqueue refuses an unknown session
- **WHEN** an Input is enqueued with `background` for a session the pool does not know
- **THEN** the result is `session-not-found` and nothing is stored

#### Scenario: Failed background delivery is only logged
- **WHEN** an `answer` is enqueued with `background` for a session whose turn runs, and the agent refuses the delivery
- **THEN** the call returned the stored Input, the Input is still `queued`, and one warning with the session id is logged

### Requirement: No delivery before a session is resumed
After a restart the pool MUST NOT deliver an Input to a stored session, or decide the effort of its milestone, before that session is resumed or launched. An Input enqueued in between SHALL stay `queued` with its trigger undecided, and SHALL be handled once it is (see "Resume after restart").

#### Scenario: Milestone enqueued before the resume keeps its effort decision
- **WHEN** a main session on an unflagged model with effort `medium` was idle when the app stopped, a new pool on the same store enqueues an `answer` milestone for it before `recover`, the decider answers `high`, and `recover` then runs
- **THEN** no effort request is made before `recover`; afterwards one is made, the session's effort is `high`, and the agent receives the Input once

### Requirement: Shaping session replacement delay
Ensuring without a retry SHALL replace the latest Shaping session only once a delay since that session ended has passed: 10 seconds when no replacement of the Shaping was opened in the last 30 minutes, 30 seconds when one was, and 90 seconds when two or more were. A replacement is a Shaping session of generation 2 or higher; it counts as opened when it is created, also while it waits for a slot.

#### Scenario: First replacement waits 10 seconds
- **WHEN** Shaping `sh-1`'s generation 1 session finished a turn and exits, and its session is ensured
- **THEN** no session is opened before 10 seconds after the exit, and generation 2 is opened at 10 seconds

#### Scenario: Delays grow with the replacements in the window
- **WHEN** each Shaping session of `sh-1` finishes a turn and exits, and its session is ensured after each exit
- **THEN** the first four replacements are opened 10, 30, 90 and 90 seconds after the exit before them

#### Scenario: An elapsed delay adds no wait
- **WHEN** the latest Shaping session ended 10 minutes ago with no replacement in the last 30 minutes, and its session is ensured
- **THEN** the next generation is opened at once

### Requirement: Waiting Shaping session replacement
When the failure cap and the budget allow a replacement but its delay has not passed, ensuring without a retry MUST open none and SHALL schedule one ensure without a retry for when it passes; at most one SHALL be waiting per Shaping. A scheduled ensure that throws SHALL be logged by the Shaping id and the error name.

#### Scenario: Ensuring again while a replacement waits
- **WHEN** a replacement of `sh-1` waits, and its session is ensured twice more before the delay has passed
- **THEN** one ensure is waiting, one session is opened when the delay counted from the exit has passed, and it receives the sources added meanwhile

#### Scenario: A failing scheduled ensure is logged
- **WHEN** opening the replacement throws when the delay has passed
- **THEN** one error names `sh-1` and the error name

### Requirement: Shaping session replacement budget
Ensuring without a retry MUST NOT open a replacement of a Shaping that had 5 or more replacements opened in the last 30 minutes, or 20 or more in the last 24 hours, whatever turns they finished. A replacement opened exactly one window ago or earlier MUST NOT count toward that window.

#### Scenario: Sessions that finish a turn and exit are stopped
- **WHEN** every Shaping session of `sh-1` finishes a turn and exits, and its session is ensured after each exit
- **THEN** after generation 6 exits no session is opened, none is scheduled, and one error names `sh-1`, the count 5 and the 30 minutes

#### Scenario: Sessions that work longer are stopped by the daily limit
- **WHEN** every Shaping session of `sh-1` finishes a turn and exits 10 minutes after it was opened, and its session is ensured after each exit
- **THEN** after generation 21 exits no session is opened, none is scheduled, and one error names `sh-1`, the count 20 and the 24 hours

#### Scenario: The daily limit passes
- **WHEN** the daily limit of `sh-1` was reached, 24 hours pass and its session is ensured
- **THEN** the next generation is opened

#### Scenario: An ensure after the window opens again
- **WHEN** the 30-minute limit of `sh-1` is reached, 30 minutes pass, a source is added and its session is ensured
- **THEN** the next generation is opened and receives that source

#### Scenario: The count survives a restart
- **WHEN** the 30-minute limit of `sh-1` is reached, and its session is ensured without a retry by a newly built service over the same store within the window
- **THEN** no session is opened

### Requirement: Refused Shaping session replacement
When the budget refuses a replacement, ensuring MUST schedule nothing and SHALL log one error naming the Shaping, the count and the window of the limit reached, the shorter window when both are. The failure cap SHALL be checked before the delay and the budget; when it refuses, only its error is logged and nothing is scheduled.

#### Scenario: The window alone opens nothing
- **WHEN** the 30-minute limit of `sh-1` is reached and 30 minutes pass without an ensure
- **THEN** no session is opened

#### Scenario: An ensure within the window is refused
- **WHEN** the 30-minute limit of `sh-1` is reached, a source is added within the window and its session is ensured
- **THEN** no session is opened, and a second error names `sh-1`, the count 5 and the 30 minutes

#### Scenario: The failure cap answers first
- **WHEN** three Shaping sessions of `sh-1` in a row failed without finishing a turn, and its session is ensured
- **THEN** only the failure cap's error is logged, and nothing is scheduled

### Requirement: Retry past the replacement limits
Ensuring with a retry SHALL open the next generation at once when no Shaping session is live, whatever the delay and the budget, and SHALL cancel a waiting replacement. The session it opens SHALL count as a replacement when its generation is 2 or higher.

#### Scenario: A retry passes a spent budget once
- **WHEN** the 30-minute limit of `sh-1` is reached and its session is ensured with a retry, exits after a finished turn, and is ensured without a retry while all six replacements are in the last 30 minutes
- **THEN** the retry opens generation 7 at once, and the later ensure opens none and logs the count 6

#### Scenario: A retry replaces a waiting replacement
- **WHEN** a replacement of `sh-1` waits and its session is ensured with a retry
- **THEN** the next generation is opened at once, and no second one when the delay has passed

### Requirement: Cancelling a waiting replacement
Closing the sessions of a Shaping, and disposing the Shaping sessions, SHALL cancel its waiting replacement. After disposing, nothing MUST be scheduled, also by an ensure that was still running.

#### Scenario: Closing cancels the waiting replacement
- **WHEN** a replacement of `sh-1` waits, its sessions are closed, and the delay passes
- **THEN** no session is opened

#### Scenario: Disposing cancels every waiting replacement
- **WHEN** replacements of two Shapings wait and the Shaping sessions are disposed
- **THEN** nothing is waiting, and no session is opened when the delays pass

#### Scenario: A running ensure schedules nothing after disposing
- **WHEN** the Shaping sessions are disposed while an ensure that would wait is still reading the sessions
- **THEN** nothing is waiting after that ensure ends

### Requirement: Recorded session turns
The pool SHALL store one record per turn of a session, numbered from 1 in turn order across restarts, with its state (`running`, `completed`, `interrupted` or `failed`), the number of its tool calls that completed or failed, the number of those that failed and the instant of its last recorded change. An update that arrives outside a turn SHALL change no record. Turns SHALL NOT change the session's activity rows or activity version.

#### Scenario: Turn counts its tool calls
- **WHEN** a turn runs one tool call that completes and two that fail, and then ends
- **THEN** its record has state `completed`, 3 finished tool calls and 2 failed

#### Scenario: Turn end reason is kept
- **WHEN** one turn of a session is interrupted and the next one fails
- **THEN** their records are numbered 1 and 2 and have the states `interrupted` and `failed`

#### Scenario: Update outside a turn is not recorded
- **WHEN** a message and a failed tool call arrive while the session has no running turn
- **THEN** no turn is stored, and the session's activity shows both

### Requirement: Turns after a restart
A session SHALL have at most one `running` turn. One left by an earlier run of the application SHALL become `interrupted`, with its instant unchanged, before the resumed session handles any update.

#### Scenario: Turns survive a restart
- **WHEN** a session has an ended turn with 4 failed tool calls and a running turn with 1, the application restarts, and the resumed session starts another turn
- **THEN** its records are the first turn unchanged, the second as `interrupted` with its 1 failed call and its instant unchanged, and a third as `running`

### Requirement: Turn recording order and failure
A tool call or a turn end SHALL be recorded before the step boundary it makes is handled. A turn that cannot be stored SHALL log a warning with the error name only, and MUST NOT stop the update from being handled; the next change of the same turn SHALL store the whole turn again. A turn whose number cannot be read when it starts SHALL NOT be recorded. The change to `interrupted` after a restart SHALL be tried again when the session's next turn starts. A turn whose end could not be stored therefore becomes `interrupted` when a later turn's start is stored.

#### Scenario: A turn that cannot be stored
- **WHEN** storing a turn fails during a running session with an undecided `chat` trigger, and a tool call completes
- **THEN** a warning with the error name is logged, the activity row is stored, and the batch is decided

### Requirement: Round four candidates
The candidates of an implementer session at fix round 4 that knows its previous tier SHALL be those of the `decider-rules` "Fix round four offer", for the decider list and for the rules fallback alike, each with the efforts that offer allows, or its own efforts when it shares none with the offer. The offer SHALL be made from the eligible models regardless of slots; when every model of the offer is busy, the launch SHALL wait for one of them and MUST NOT take a model outside the offer.

#### Scenario: Decider sees higher tiers only
- **WHEN** an implementer session at fix round 4 with previous tier `broad` is launched with `basic`, `broad` and `deep` candidates
- **THEN** the request sent to the decider list holds only the `deep` candidates

#### Scenario: Already at the highest tier
- **WHEN** the previous tier is `deep`, frontier is off and the candidates are `broad` and `deep`
- **THEN** the request holds only the `deep` candidates and offers the effort `xhigh` only

#### Scenario: Unusable tier answer stays inside the offer
- **WHEN** the decider answers tier `broad` for that request
- **THEN** a `deep` candidate is chosen

#### Scenario: Busy higher tier is waited for
- **WHEN** a round-4 launch with previous tier `broad` finds a free `broad` model and the only `deep` model without a free slot, and that slot is then released
- **THEN** the session stays `pending` until then and is created on the `deep` model

### Requirement: Pinned launch
A session opened with a pinned model and effort SHALL be launched on that model, with the effort clamped to the efforts it offers, without asking the decider list, when the model is among the eligible models of its role, regardless of slots; when the model is busy, the launch SHALL wait for it. Without a pinned model, or when it is not eligible, the model SHALL be decided as for any session, and the effort SHALL be the pinned one clamped to that model.

#### Scenario: Pin is used
- **WHEN** a session pinned to `model-b` with effort `high` is launched and `model-b` is eligible
- **THEN** it is created on `model-b` with `high`, its decision id is empty, and the decider list is not asked

#### Scenario: Busy pinned model is waited for
- **WHEN** a session is pinned to `model-b`, whose only slot is held while `model-a` is free, and the slot is then released
- **THEN** the session stays `pending` until then and is created on `model-b`

#### Scenario: Pinned model disabled while waiting
- **WHEN** a session waits for its busy pinned model and the model is disabled
- **THEN** the next launch attempt asks the decider list and creates the session on another model

#### Scenario: Pinned model is gone
- **WHEN** the pinned model was disabled
- **THEN** the decider list is asked, and the session is created on its model with the pinned effort clamped to it

### Requirement: Dispatch facts survive
The unit, attempt number, tried models and pin a session was opened with SHALL be stored with the session and be kept by the successor that recovery opens for it.

#### Scenario: Successor keeps the pin
- **WHEN** a pinned session is `starting` when the pool is disposed and a new pool recovers
- **THEN** its successor is launched on the pinned model and records usage for the same unit

### Requirement: Resting a session
Resting an idle session SHALL end its agent process, revoke its token and make it `resting`, keeping its agent session id, model and effort. It MUST NOT publish `session.ended`. A running session MUST be refused with `session-busy`; resting a resting session SHALL do nothing. A resting session SHALL take no slot, receive no Input and not be resumed at app start; stopping it SHALL make it `closed`. Reattaching SHALL resume its agent session as after a restart, with a new token, make it `idle` and deliver its queued Inputs. A failed reattach SHALL make it `failed` and answer `unavailable`.

#### Scenario: Rest and reattach
- **WHEN** an idle session is rested and later reattached
- **THEN** its agent process ended at the rest, the agent receives a resume with the same agent session id at the reattach, and the session is `idle` on its earlier model and effort

#### Scenario: Restart leaves it resting
- **WHEN** a pool recovers on a store with a resting session
- **THEN** the agent port receives no resume for it and it is still `resting`

#### Scenario: Input waits for the reattach
- **WHEN** an Input is enqueued for a resting session, which is then reattached
- **THEN** the agent receives the Input once, after the resume

#### Scenario: Reattach fails
- **WHEN** the agent refuses the resume
- **THEN** the result is `unavailable` and the session is `failed`

### Requirement: Fix round effort
Setting the fix round effort of an idle session SHALL ask the decider list's effort policy with that round, send the level it fixes to the agent and store it, whatever the session's role and its model's `effort-change-breaks-cache` flag. When the decision cannot be recorded, the highest level the model offers SHALL be used. A level equal to the current one SHALL NOT be sent. A refusal by the agent SHALL be logged and answered with `unavailable`, keeping the effort.

#### Scenario: Round five on a flagged model
- **WHEN** the fix round effort for round 5 is set on an implementer session at `high` whose model is flagged and offers up to `max`
- **THEN** the agent receives `max`, the session stores it, and one effort decision with entry `rules` is recorded

### Requirement: Turn end listeners
The pool SHALL call its turn end listeners once for each ended turn of a session, with the session id, after the session is stored `idle` and its usage is recorded, and outside the session's serial chain. A listener that throws SHALL be logged and MUST NOT affect the session or other listeners.

#### Scenario: Listener may use the session
- **WHEN** a turn ends and the listener enqueues an Input for the same session and awaits it
- **THEN** the call returns and the Input starts the next turn

### Requirement: Launch blocked listeners
The pool SHALL call its launch blocked listeners once per session when a launch attempt finds no eligible model for the session's role, regardless of slots, finds eligible models of which none is busy and the decision can use none (for a round-4 session, those of its offer), or finds no working sandbox, with the session id and the reason `no-model` or `no-sandbox`, outside the session's serial chain. Waiting for a slot, the origin or a resume of the change MUST NOT call them. The session SHALL stay `pending`.

#### Scenario: No model for the role
- **WHEN** a reviewer session is launched twice while no model is eligible
- **THEN** the listener was called once with `no-model` and the session is `pending`

#### Scenario: No model while the pool is busy
- **WHEN** a session of another role holds a slot and a session is launched whose role has no eligible model
- **THEN** the listener is called at that attempt with `no-model`

#### Scenario: Eligible models that cannot be used
- **WHEN** a session is launched whose decision needs a tier below `frontier` while every eligible model is `frontier`, and none of them is busy
- **THEN** the listener is called once with `no-model` and the session is `pending`

#### Scenario: Unusable while another model is busy
- **WHEN** the same launch is tried while an eligible model is busy
- **THEN** no listener is called at that attempt

#### Scenario: Full slots are not a block
- **WHEN** a launch waits because every slot is held
- **THEN** no listener is called

### Requirement: Recovery is awaitable
The pool SHALL offer a promise that resolves once its first recovery has ended, also when parts of it failed.

#### Scenario: Waiting for the recovery
- **WHEN** the promise is taken before the origin is set and the pool then recovers three sessions
- **THEN** it resolves after the three were handled

### Requirement: Interrupted subagents
A subagent session closed by the interrupt of its change's main session SHALL store the end reason `interrupted`; its `session.ended` event keeps the reason `closed`.

#### Scenario: Interrupt is told apart from a close
- **WHEN** one implementer is closed by an interrupt and another by a stop
- **THEN** their stored end reasons are `interrupted` and `closed`, and both events carry `closed`

### Requirement: Continue after a cut turn
When recovery resumes a session of any role that was `running`, the pool SHALL enqueue one `signal` telling it that the app restarted and that it should continue its work, unless an Input that wakes it is already queued or the session waits after an interrupt. A further restart before the session read that `signal` MUST NOT add another.

#### Scenario: Cut turn continues
- **WHEN** the app stopped during an implementer's turn whose Inputs were all read, and a new pool recovers
- **THEN** the agent is resumed and starts a turn with one Input telling it to continue

#### Scenario: Idle session is left alone
- **WHEN** a recovered implementer session was `idle`
- **THEN** it receives no such Input

#### Scenario: Other roles continue
- **WHEN** the app stopped during a turn of a Shaping session and of a scout whose Inputs were all read, and a new pool recovers
- **THEN** each starts a turn with one Input telling it to continue

#### Scenario: Main session continues
- **WHEN** the app stopped during a main session's turn whose Inputs were all read, and a new pool recovers
- **THEN** the agent is resumed and starts a turn with one Input telling it to continue

#### Scenario: Interrupted main session is not woken
- **WHEN** a main session was interrupted, the app stopped before the turn had ended, and a new pool recovers
- **THEN** the session is `idle`, no such Input is stored, and no turn starts

#### Scenario: Two restarts without a turn
- **WHEN** the app stops during a turn, starts, stops before the resumed session took a turn, and starts again
- **THEN** the session holds one such Input

### Requirement: Tool call detail
The pool SHALL store with a `completed` or `failed` tool call row its diffs and its output, when the update has them. A call SHALL keep at most 20 diffs, each side of a diff at most 8 KiB with its beginning kept, and at most 8 KiB of output with its end kept; everything cut SHALL be marked as cut, with the number of diffs left out. A diff path inside the session's working directory SHALL be stored relative to it. Rows stored before this requirement SHALL read back without a detail.

#### Scenario: Edited file is stored with its diff
- **WHEN** a session with working directory `/w` completes tool call `Edit a.ts` with a diff of `/w/src/a.ts` from `one` to `two`
- **THEN** its activity row holds one diff of `src/a.ts` with old text `one` and new text `two`, not marked as cut

#### Scenario: Long output keeps its end
- **WHEN** a tool call completes with 20,000 bytes of output
- **THEN** the row holds the last 8,192 bytes and is marked as cut

#### Scenario: Many diffs are bounded
- **WHEN** a tool call completes with 25 diffs, the first with a new text of 9,000 bytes
- **THEN** the row holds the first 20 diffs, says that 5 were left out, and the first diff holds the first 8,192 bytes marked as cut

#### Scenario: Older rows have no detail
- **WHEN** a store with activity rows from before the detail column is migrated and read
- **THEN** each row reads back with its text and no detail

### Requirement: Secrets are removed from activity
Before an activity row is stored, every known secret of the session SHALL be replaced by `[redacted]` in its text, diffs and output, before anything is cut; a message row built from several updates SHALL be checked as a whole. The known secrets SHALL be the session's resolved MCP environment values and header values (a `Bearer` value also without its prefix), its session token and the app's known secrets. A value shorter than 8 characters SHALL NOT be replaced.

#### Scenario: Secret in a command's output
- **WHEN** a session was launched with a stdio server whose variable `TOKEN` resolves to `s3cret-value`, and a tool call named `echo s3cret-value` completes with output `s3cret-value` and a diff adding `key=s3cret-value`
- **THEN** no stored activity row contains `s3cret-value`, and its name, output and diff show `[redacted]`

#### Scenario: Secret known after the launch
- **WHEN** a forge token becomes known to the app after the session was launched, and a tool call then outputs it
- **THEN** the stored output shows `[redacted]`

#### Scenario: Secret in a message and a permission title
- **WHEN** the agent of that session sends the message updates `the key is s3cret` and `-value`, and asks permission for `echo s3cret-value`
- **THEN** its message row reads `the key is [redacted]` and its permission row holds no `s3cret-value`

#### Scenario: Short values are left alone
- **WHEN** a variable of a session's MCP server resolves to `true` and a tool call completes with output `true`
- **THEN** the stored output is `true`

### Requirement: Waiting after an interrupt
After an interrupt of a main session whose turn runs, the session SHALL wait: no Input SHALL be delivered to it and nothing SHALL wake it until an `instruction` or `answer` is stored for it after the interrupt and the interrupted turn has ended. That Input SHALL end the wait, and the queued Inputs SHALL then be delivered in their order. A `signal` or `notice` MUST NOT end the wait.

#### Scenario: Queued signal does not restart the session
- **WHEN** a `signal` is queued for a running main session, the session is interrupted, and a second `signal` is enqueued
- **THEN** the session is `idle` and the agent receives neither

#### Scenario: Milestone queued before the interrupt waits
- **WHEN** an `answer` with a `gate` trigger is held for the end of a running main session's turn, and the session is interrupted
- **THEN** the session is `idle`, the `answer` stays `queued` and no effort request is made

#### Scenario: Instruction during the ending turn
- **WHEN** a main session is interrupted and an `instruction` is enqueued before the interrupted turn has ended
- **THEN** the turn ends `interrupted` and the agent then receives the `instruction` once, in a new turn

#### Scenario: New instruction ends the wait
- **WHEN** a `signal` was queued before the interrupt and an `instruction` is enqueued after it
- **THEN** the agent receives the `signal`, then the `instruction`

### Requirement: Scope of the wait
The wait after an interrupt SHALL survive a restart of the app. A session that replaces the waiting one SHALL inherit it when the app start replaces an ended session, and MUST NOT when the user asked for the replacement. Interrupting a session with no running turn, or a failed interrupt, MUST NOT start a wait; whether a turn runs SHALL be read from the agent session, not from the stored state.

#### Scenario: Wait survives a restart
- **WHEN** an interrupted main session has a `queued` signal and an unread `delivered` instruction, and the pool is disposed and recovered on the same store
- **THEN** the session is resumed `idle` and receives nothing until a new `instruction` is enqueued

#### Scenario: Replacement does not wait
- **WHEN** an interrupted main session with a queued `signal` is replaced by the user
- **THEN** the new session receives the `signal` and its handoff

#### Scenario: Interrupt of an idle session starts no wait
- **WHEN** an idle main session is interrupted and a `signal` is then enqueued
- **THEN** the agent receives the `signal`

#### Scenario: Earlier wait is kept
- **WHEN** a main session waits after an interrupt and is interrupted again while idle, and a `signal` is then enqueued
- **THEN** the agent receives nothing

#### Scenario: Turn ended just before the interrupt
- **WHEN** the agent session is already `idle` while the stored state still reads `running`, and the session is interrupted
- **THEN** the interrupt succeeds, no wait starts and a queued `signal` is delivered

#### Scenario: Automatic replacement keeps waiting
- **WHEN** an interrupted main session with a queued `signal` cannot be resumed after a restart, and the app start replaces it
- **THEN** the new session holds the `signal`, its context, its phase entry and its handoff, and starts no turn

#### Scenario: Instruction ends an inherited wait
- **WHEN** a new `instruction` is then enqueued for the change's main session
- **THEN** the new session starts a turn

### Requirement: Interrupt does not wait for the agent
An interrupt SHALL send the cancel without waiting for any request the agent has not answered. The interrupted turn SHALL end when its prompt returns, whatever stop reason the agent gives, and MUST NOT continue with Inputs held for the turn's end. When a steering request is answered after the interrupt, an Input the agent took (`injected`, `startedNewTurn`) MUST NOT be sent again, and one it did not take MUST NOT start a turn. Held Inputs and Inputs not taken SHALL be sent with the next turn.

#### Scenario: Unanswered steering request
- **WHEN** a steering request of a running main session is unanswered and the session is interrupted
- **THEN** the agent receives the cancel before it answers the steering request

#### Scenario: Second Input of a wake hangs
- **WHEN** an idle session is woken with two Inputs, the agent runs with the first, never answers the steering of the second, and the session is interrupted
- **THEN** its stored state read `running` before the interrupt, and the agent receives the cancel

#### Scenario: Agent finishes as the cancel arrives
- **WHEN** an agent without steering holds an Input, the session is interrupted, and the running prompt returns `end_turn`
- **THEN** the turn ends `interrupted`, no further prompt is sent, and the held Input is sent with the next turn

#### Scenario: Late steering answer
- **WHEN** a session is interrupted and the agent then answers the pending steering request with `promptRequired`
- **THEN** no turn starts and that Input is sent with the next turn

#### Scenario: Late injected answer
- **WHEN** a session is interrupted, the agent then answers the pending steering request with `injected`, and a new `instruction` starts the next turn
- **THEN** the next prompt holds only the new `instruction`

### Requirement: Subagents stop in the background
An interrupt SHALL answer once the cancel is sent, without waiting for the subagents it stops. A subagent that cannot be stopped MUST NOT keep another one running, and its failure SHALL be logged.

#### Scenario: Hung subagent does not hold the interrupt
- **WHEN** a main session and two subagents of its change run, the first subagent never answers a steering request, and the main session is interrupted
- **THEN** the interrupt answers, the main turn ends `interrupted` and the second subagent is `closed`

### Requirement: Inputs stored through the queue are delivered
When `input.queued` is published for a pool session, the pool SHALL schedule its delivery as for an Input enqueued through the pool. A failure MUST NOT fail the producer's enqueue.

#### Scenario: Queue-only instruction wakes an idle session
- **WHEN** an `instruction` is enqueued for an idle session through the Input queue, not through the pool
- **THEN** the session starts a turn with it

#### Scenario: Queue-only instruction reaches a running session
- **WHEN** an `instruction` is enqueued through the Input queue for a session whose turn runs
- **THEN** the agent receives it once, during that turn

#### Scenario: Milestone still waits for its decision
- **WHEN** a phase milestone is enqueued through the pool for an idle main session on an unflagged model
- **THEN** its effort is decided once before the agent receives it, and it is delivered once

#### Scenario: Input of an unknown session
- **WHEN** an Input is enqueued through the queue for a session id the pool does not know
- **THEN** the enqueue succeeds and the pool delivers nothing

### Requirement: Shaping session ensure result
Ensuring the session of a Shaping SHALL report whether it opened a session, found a pending or live one, or opened none.

#### Scenario: Ensure reports what it did
- **WHEN** an active Shaping without a session is ensured twice, and a declined Shaping is ensured
- **THEN** the results are opened, already live, and not opened

### Requirement: Session read
The pool SHALL return one session by id with its project, subject, role, state, model, effort, task id, phase kind, creation and end times, end reason, activity version and whether it waits after an interrupt, or nothing for an unknown id, reading only the store. The session list SHALL carry the same fields.

#### Scenario: One session is read
- **WHEN** a scout session of change `c1` is read by its id, and an unknown id is read
- **THEN** the first returns role `scout`, subject change `c1` and its task id, the second nothing, and the agent session adapter receives no call

### Requirement: Waiting launches follow changes
The pool SHALL try its waiting launches again, with no other event, after a worker model or agent of the pools changed, after a project's settings or the app settings changed, and after the tier cut points changed. The publisher of such a change MUST NOT wait for a launch. A change of the orchestrator pool SHALL NOT try them. A scheduler run that fails MUST NOT keep later ones from running.

#### Scenario: Enabled model starts the launch
- **WHEN** a scout session waits because its only model is disabled, and the model is then enabled
- **THEN** the session is created on that model with no other event

#### Scenario: Ready agent starts the launch
- **WHEN** a session waits because the last check of the only agent failed, and a new check succeeds
- **THEN** the session is created

#### Scenario: Changed project setting starts the launch
- **WHEN** a session waits because the only model is `frontier` and the project's frontier switch is off, the switch is turned on, and the decider then answers tier `frontier`
- **THEN** the session is created on that model

#### Scenario: Publisher does not wait
- **WHEN** a model is enabled for a waiting launch whose agent start hangs
- **THEN** the edit of the model returns

#### Scenario: Raised session limit starts the launch
- **WHEN** a launch waits because `totalSessions` is reached, and the limit is raised
- **THEN** the session is created with no other event

#### Scenario: Orchestrator pool changes nothing
- **WHEN** a model is added to the orchestrator pool while a launch waits
- **THEN** no launch is tried

#### Scenario: Failed pass does not stop later ones
- **WHEN** reading the waiting sessions fails once while the scheduler runs, and a model is then enabled
- **THEN** the waiting session is created

### Requirement: Waiting launch asks once
After a decision ended with `no-candidate`, the pool SHALL ask the decider list again for that session only when an input of the decision changed: the free or busy eligible models with their tier, scores, cost and efforts, the project's mode, frontier switch or `emptyTier`, `reviewerIndependence`, the session's priority, the risk signals, or the tier cut points. A change of the decider list itself is not noticed. Any other failure MUST NOT be remembered. The memory need not survive a restart.

#### Scenario: Unchanged candidates ask once
- **WHEN** a launch got `no-candidate` and the scheduler runs ten times with unchanged candidates and settings
- **THEN** the decider list was asked once and one decision is recorded

#### Scenario: Changed candidates ask again
- **WHEN** a launch got `no-candidate` and the tier of an eligible model is then edited
- **THEN** the decider list is asked once more

#### Scenario: Changed cut points ask again
- **WHEN** a launch got `no-candidate` and a tuning of the tier cut points is then published
- **THEN** the decider list is asked once more

#### Scenario: Temporary failure is asked again
- **WHEN** a decision failed with `store-failed`, the rules found no candidate, and the scheduler runs again
- **THEN** the decider list is asked again

### Requirement: Waiting launch checks its model
Before a waiting launch uses a model decided at an earlier attempt, that model SHALL still be among the models the session may be offered (in fix round 4 those of its offer), free or busy, and still offer the decided effort or no effort list; otherwise the decision MUST be dropped and made again.

#### Scenario: Decided model disabled while waiting
- **WHEN** a launch was decided on `model-a`, waits for a slot, `model-a` is disabled and a slot frees
- **THEN** the decider list is asked again and the session is created on another model

#### Scenario: Decided model still eligible
- **WHEN** a launch was decided on `model-a`, waits for a slot, and a slot frees
- **THEN** the session is created on `model-a` and the decider list was asked once

#### Scenario: Decided effort no longer offered
- **WHEN** a launch was decided on `model-a` with effort `xhigh`, waits for a slot, and the model then offers up to `high` only
- **THEN** the decider list is asked again

### Requirement: Session request assembly
Before creating the agent session, the pool SHALL report the runtime tools the agent profile knows, then plan the session with the MCP library, prepare its skills with the skill library using the profile's delivery method or, when the profile has none, the agent row's, materialise the role's core skill and render the role prompt as the preamble (followed by the inline skills' text for the `inline` method), issue a session token, and add the livespec MCP server (`transport` `http`, name `livespec`, URL `<origin>/mcp`, header `Authorization: Bearer <token>`) to the plan's servers. The excluded tools SHALL be the plan's exclude list plus, for the roles `shaping`, `scout`, `reviewer` and `verifier`, the built-in tools `edit` and `write`. Each server the plan skipped SHALL become a session warning naming the server and the reason. The working directory of the request, and the folder the skills are prepared for, SHALL be the directory the session was opened with, for every role. Until the daemon's origin is known, a launch SHALL wait in `pending`.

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

#### Scenario: Reviewer works in the worktree
- **WHEN** a reviewer session opened with directory `/p/acme/app/.worktrees/add-login` is launched on an agent with delivery `project-dir`
- **THEN** the request's working directory and the folder given to the skill library are `/p/acme/app/.worktrees/add-login`

### Requirement: Failed attempt keeps the request
When an attempt to serve a waiting launch throws before the launch holds a slot, or an attempt to serve a waiting wake throws before an Input was handed over, the pool SHALL keep the request waiting and serve it again as any waiting request. A slot the wake took MUST be released. A delivery that reports its failure instead of throwing is not covered.

#### Scenario: Settings read fails once
- **WHEN** reading the project settings throws once while a launch is tried, and `change.resumed` is then published for another change
- **THEN** the session is created without a restart

#### Scenario: Offer read fails once
- **WHEN** reading the eligible models throws once while a launch is tried, and `change.resumed` is then published for another change
- **THEN** the session is created without a restart

#### Scenario: Decided launch survives a failed read
- **WHEN** a launch was decided and found no free slot, reading the project settings throws once at its next attempt, and the scheduler runs again with a free slot
- **THEN** the session is created and the decider list was asked once

#### Scenario: Wake survives a failed slot request
- **WHEN** a `signal` is enqueued for an idle session, the slot request of its wake throws once, and the scheduler runs again
- **THEN** the Input is delivered once, and one warning with the session id, the kind `wake` and the error name was logged

#### Scenario: Wake survives a failure after its slot
- **WHEN** a `signal` is enqueued for an idle session, reading its queued Inputs throws once after the wake took its slot, and the scheduler runs again
- **THEN** no slot is held after the failed attempt, and the Input is then delivered once

### Requirement: Failed attempts do not loop
An attempt that throws as in "Failed attempt keeps the request" MUST NOT cause another one by itself: within one scheduler run the request SHALL be tried again only after the run finished another request or was asked to run again meanwhile. It MUST NOT keep other waiting requests from being tried. Each such attempt SHALL be logged as a warning with the session id, the kind of request and the error name, without the error message. The request of a stopped session MUST NOT be tried again.

#### Scenario: Lasting failure is tried once per run
- **WHEN** reading the project settings always throws, one launch waits and the scheduler runs once
- **THEN** the launch is tried once in that run, one warning with the session id, the kind `launch` and the error name is logged without the error message, and the session stays `pending`

#### Scenario: Failed request does not hold up the others
- **WHEN** two launches wait, every attempt of the one first in service order throws, and the scheduler runs
- **THEN** the other launch is served in that run, and the first one is tried once more after it

#### Scenario: Stopped session is not tried again
- **WHEN** every attempt of a launch throws, its session is stopped, and the scheduler runs again
- **THEN** the launch is not tried and the session is `closed`

### Requirement: Launch failure after its slot is final
A launch that fails after its slot was taken MUST NOT be tried again, and its session SHALL end as `failed` when that state can be stored.

#### Scenario: Failure after the slot ends the launch
- **WHEN** planning the session's MCP servers throws once after the launch took its slot, and the scheduler runs again
- **THEN** the session is `failed`, `session.ended` with reason `failed` is published once, no slot is held and the launch is not tried again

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

### Requirement: Role holder
Every session SHALL belong to a role of its subject: the main session of a change, the Shaping session of a Shaping, or for any other session the task it was opened for, or the role of the session it was opened to follow. The holder of a role SHALL be the session of that role stored last, in whatever state it is.

#### Scenario: Ended session holds until it is replaced
- **WHEN** main session `s-1` is `failed` and has no successor
- **THEN** it is still the holder

#### Scenario: Other tasks are other roles
- **WHEN** two scouts of one Shaping were opened for different tasks
- **THEN** each holds its own role

#### Scenario: Follower with another task
- **WHEN** an implementer session is opened for a new task to follow session `s-1`
- **THEN** it is the holder read by `s-1`

#### Scenario: Sessions stored at the same instant
- **WHEN** a session and its successor carry the same creation time
- **THEN** the successor is the holder

### Requirement: Role holder reads
The holder of a session's role SHALL be readable from the store alone, by session id, by change and by Shaping, also inside a caller's transaction. A listed or read session SHALL say whether it holds its role.

#### Scenario: Successor holds the role
- **WHEN** main session `s-1` of a change was replaced by `s-2`
- **THEN** the holder read by `s-1`, by `s-2` and by the change is `s-2`, and only `s-2` is listed as holding its role

### Requirement: Inputs follow the role
An unread Input of a session that no longer holds its role SHALL be moved to the holder, once and in queue order, together with its effort trigger when that has no outcome yet. This SHALL hold for Inputs unread at the replacement, for Inputs stored for the earlier session afterwards, and, at recovery, for Inputs a stop of the app left behind. A session that no longer holds its role MUST NOT be given a further Input.

#### Scenario: Late Input reaches the successor
- **WHEN** `s-1` was replaced by `s-2` and an `answer` is then enqueued for `s-1`
- **THEN** `s-2` receives it once and `s-1` holds no unread Input

#### Scenario: Input during the replacement
- **WHEN** an Input is stored for `s-1` after its successor was stored and before the replacement ends
- **THEN** the successor receives it once

#### Scenario: Replacement cut by a stop of the app
- **WHEN** the app stops after the successor of `s-1` was stored and before its unread Inputs were moved, and starts again
- **THEN** the successor receives each of them once

#### Scenario: Successor replaced before it took over
- **WHEN** the app stops while the successor `s-2` of `s-1` is `starting` and an Input of `s-1` was not moved yet, starts again, and `s-2` is replaced by `s-3`
- **THEN** `s-3` receives that Input once

#### Scenario: Open effort trigger moves
- **WHEN** an `instruction` with an undecided `chat` trigger is unread when its session is replaced
- **THEN** the trigger belongs to the successor and is decided with its next effort decision

### Requirement: Inputs that do not follow at once
When the holder was opened for another task, an Input whose key names the earlier task MUST stay behind. An Input stored for an ended holder SHALL stay unread until a successor takes it over.

#### Scenario: Old task stays behind
- **WHEN** an implementer with an unread task and an unread note is followed by a session with another task
- **THEN** the successor receives the note and not the earlier task

#### Scenario: Input waits for a successor
- **WHEN** a `signal` is enqueued for a `failed` main session, which is then replaced
- **THEN** the successor receives it once

### Requirement: No session for closed work
The pool SHALL ask through a port whether the work of a session is open: its change is started or its Shaping active, and the review dispatch or survey its task names, when one is stored, has not ended. Opening or replacing a session of closed work SHALL be refused with `work-closed`. When the answer cannot be read, the work SHALL count as open and a warning be logged.

#### Scenario: Replacing for a closed change
- **WHEN** the main session of a merged change is replaced
- **THEN** the answer is `work-closed` and no session is stored

#### Scenario: Unreadable answer
- **WHEN** the port rejects while a session is launched
- **THEN** the launch goes on and one warning names the session

### Requirement: Stored sessions of closed work
A session of closed work that waits for its launch SHALL become `closed` without an agent. At recovery, a stored session of closed work that has not ended, a `resting` one included, SHALL become `closed` without being resumed.

#### Scenario: Closed change at a restart
- **WHEN** a change was abandoned, the app stopped before its main session was closed, and it starts again
- **THEN** the session is `closed` and its agent was not resumed

#### Scenario: Approved Shaping at a restart
- **WHEN** a Shaping was approved, the app stopped before its sessions were closed, and it starts again
- **THEN** its Shaping session and its scouts are `closed` and no agent was resumed

#### Scenario: Subject closed while a launch waits
- **WHEN** a session waits for a slot, its change is abandoned, and a slot frees
- **THEN** the session is `closed` and no agent was created

### Requirement: Agent start limit
An agent that has not answered 120 seconds after the pool asked for its session to be created or resumed SHALL be ended, whatever agent it is: its process is stopped, the session becomes `failed`, `session.ended` with reason `failed` is published, its slot and token are released, its unread Inputs are kept, and a warning names the session, the agent and the limit.

#### Scenario: Silent launch
- **WHEN** an agent never answers its launch and 120 seconds pass
- **THEN** the session is `failed`, its slot is free, and one warning names the session, the agent and 120000 ms

#### Scenario: Silent resume
- **WHEN** a stored session is resumed after a restart, its agent never answers and 120 seconds pass
- **THEN** the session is `failed`, its unread Inputs are kept, and the recovery ends

#### Scenario: Silent Shaping agent
- **WHEN** the agent of a Shaping session never answers its launch and the limit passes
- **THEN** the session is replaced under the failure cap, the delay and the budget

### Requirement: Agents that finish starting
An agent that finishes starting before the limit MUST NOT be affected by it, and one that finishes later MUST NOT open a session. The limit SHALL be measured with the pool's timers.

#### Scenario: Start within the limit
- **WHEN** an agent answers its launch after 119 seconds
- **THEN** the session is `idle`, and nothing happens when the limit passes

#### Scenario: Answer after the limit
- **WHEN** an agent answers its launch after the limit has passed
- **THEN** no agent session is left open and the session stays `failed`
