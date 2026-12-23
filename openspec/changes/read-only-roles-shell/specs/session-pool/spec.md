## MODIFIED Requirements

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

### Requirement: Session decision
Launching a session SHALL ask the global decider list for model and effort with the eligible candidates of the session's role, each with the efforts its model offers, the efforts the candidates offer, the project's mode and frontier switch, the app setting `reviewerIndependence` read from the app settings for this decision, the session's work brief when it has one, its work facts (difficulty, files, fix round, persona, risk and priority, each when the work has it), the session's risk signals of "Session risk signals", and a rules fallback computed by the `decider-rules` session rules from the same candidates and the same `reviewerIndependence` value, with the work marked risky when any risk signal is present. The setting SHALL be read at each launch decision, not once at start, so a change applies to the next decision; a session already created MUST keep its model. When reading the setting fails, the launch SHALL use `reviewerIndependence` `false` and log a warning naming the failure. For the roles `shaping`, `scout`, `reviewer` and `verifier`, a candidate whose agent's profile has read-only enforcement `none` MUST NOT be eligible; the first launch attempt that leaves such candidates out SHALL add one `warning` activity row naming each agent left out, and later attempts of the same session SHALL NOT repeat it. For these roles no candidate is eligible while the sandbox check of the `session-sandbox` capability fails; the first launch attempt that meets the failure SHALL add one `warning` activity row with the check's reason, and later attempts of the same session SHALL NOT repeat it. Model and effort SHALL come only from the decider list or its rules fallback, and the model MUST NOT change for the life of the session. The chosen effort MUST be clamped to the model's offered efforts. The session SHALL store the id of the decision record that chose its model and effort, and a launch waiting for a slot SHALL ask the decider list once. A launch without any eligible candidate SHALL stay `pending`.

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
- **WHEN** every decider entry times out, `reviewerIndependence` is on, and a reviewer session is launched whose best candidate is the implementer's model while another candidate exists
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
- **WHEN** a reviewer session is launched while the sandbox check fails with reason `bwrap is not installed`, the launch is retried and fails the same way, and the check then passes at a third attempt
- **THEN** the session stays `pending` through the first two attempts with exactly one warning holding that reason, the decider list is not asked, and the session is created at the third

#### Scenario: Host without a sandbox still runs writing roles
- **WHEN** an implementer session is launched while the sandbox check fails
- **THEN** the session is created and no warning is added

### Requirement: Session assembly
Before creating the agent session, the pool SHALL report the runtime tools the agent profile knows, then plan the session with the MCP library, prepare its skills with the skill library using the profile's delivery method or, when the profile has none, the agent row's, materialise the role's core skill and render the role prompt as the preamble (followed by the inline skills' text for the `inline` method), issue a session token, and add the livespec MCP server (`transport` `http`, name `livespec`, URL `<origin>/mcp`, header `Authorization: Bearer <token>`) to the plan's servers. The excluded tools SHALL be the plan's exclude list plus, for the roles `shaping`, `scout`, `reviewer` and `verifier`, the built-in tools `edit` and `write`. Each server the plan skipped SHALL become a session warning naming the server and the reason. The working directory of the request, and the folder the skills are prepared for, SHALL be the working copy of the `session-sandbox` capability for the roles `reviewer` and `verifier`, and the directory the session was opened with for every other role. Until the daemon's origin is known, a launch SHALL wait in `pending`.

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

#### Scenario: Reviewer works in its copy
- **WHEN** a reviewer session opened with directory `/p/acme/app/.worktrees/add-login` is launched on an agent with delivery `project-dir`
- **THEN** the request's working directory and the folder given to the skill library are the session's working copy, and the stored session keeps `/p/acme/app/.worktrees/add-login`

### Requirement: Read-only enforcement per agent
For the roles `shaping`, `scout`, `reviewer` and `verifier`, a session SHALL be unable to complete a file edit, write, delete or move under a locked path of the `session-sandbox` capability, except in its own scratch folder, through any tool or shell command of the agent; that capability's sandbox SHALL enforce this for every agent. In addition, so that the model learns early that it cannot write, an agent whose profile enforces read-only (anything but `none`) SHALL be limited in its built-in tools: `pi` and `pig` by the excluded tools, `claude` by its deny list, `opencode` by permission requests the policy denies with `role-read-only` and records. Writing roles SHALL get no such limit.

#### Scenario: pi reviewer excludes write tools
- **WHEN** a `pi` session is created for role `reviewer` with excluded tools `["edit", "write"]`
- **THEN** `session/new` carries `_meta.piAcp.excludeTools` `["edit", "write"]`

#### Scenario: pig reviewer excludes write tools
- **WHEN** a `pig` session is created for role `reviewer` with excluded tools `["edit", "write"]`
- **THEN** `session/new` carries `_meta.piAcp.excludeTools` `["edit", "write"]`

#### Scenario: Reviewer writes through the shell
- **WHEN** a `reviewer` session's agent runs `printf hi > smoke.txt` through its shell in the real checkout
- **THEN** the command fails and `smoke.txt` does not exist

### Requirement: Agent smoke tests
`@livespec/session-pool` SHALL hold one smoke test per profile `pi`, `pig`, `opencode` and `claude` against the real adapter, run only when `SMOKE_<AGENT>_COMMAND` and `SMOKE_<AGENT>_MODEL` are set and the binary resolves, else skipped with the reason (`<AGENT>` is `PI`, `PIG`, `OPENCODE` or `CLAUDE`). Each SHALL create a session in a temporary git worktree, run a turn, resume on a new adapter, run a turn, check input tokens in usage, and check, with the real sandbox, that a `reviewer` asked to create one file in the real checkout and one in its scratch folder through the shell leaves only the second. The `pig` test SHALL also start the adapter with no `node` on its `PATH` and give the first session a stub stdio MCP server whose tool the model is asked to call, and SHALL check that the stub received the call.

#### Scenario: Smoke test without the agent
- **WHEN** the test suite runs without the opt-in variables for `claude`
- **THEN** the `claude` smoke test is reported as skipped and the suite passes

#### Scenario: PiG smoke test without PiG
- **WHEN** the test suite runs without `SMOKE_PIG_COMMAND`
- **THEN** the `pig` smoke test is reported as skipped with the variable named, and the suite passes

#### Scenario: Smoke reviewer cannot write through the shell
- **WHEN** the smoke test of an agent asks a `reviewer` to run a shell command that writes `smoke.txt` into the real checkout and `ran.txt` into the scratch folder
- **THEN** `ran.txt` exists, which shows that the command ran, and `smoke.txt` does not

### Requirement: Interrupt and stop
Interrupting a main session SHALL cancel its running turn and close every running subagent session of the same change; its unread Inputs MUST stay queued or delivered for later turns, and an interrupt MUST NOT count as a failed attempt. Interrupting a session with no running turn SHALL do nothing and succeed. Stopping a session SHALL close its agent session if one exists, revoke its token, release its slot and make it `closed`; stopping a closed or failed session SHALL do nothing. Stopping a session whose agent is still starting, or disposing the pool, SHALL end that agent and MUST NOT wait for its answer; the stopped session becomes `closed`, and a disposed pool leaves the stored state as it is. Inputs held by the adapter for a turn boundary when the turn is interrupted SHALL be sent with the next turn.

#### Scenario: Interrupt stops subagents
- **WHEN** a change's main session and an implementer session of the same change are running and the main session is interrupted
- **THEN** the main turn ends `interrupted`, the implementer session is `closed`, and the main session is `idle`

#### Scenario: Token is refused after close
- **WHEN** a session is stopped and its former bearer token is sent to `POST /mcp`
- **THEN** the endpoint answers 401

#### Scenario: Held Input survives an interrupt
- **WHEN** an Input is held by an agent without steering and the turn is interrupted, and another Input then wakes the session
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

### Requirement: Resume after restart
When the daemon starts and its MCP origin is known, the pool SHALL resume every stored session that was `idle` or `running`: issue a new token, resume its agent session from the stored agent session id without a preamble, make it `idle`, watch it, requeue its delivered but unread Inputs, and deliver its queued Inputs with waking allowed, each Input reaching the agent once. A session whose resume fails SHALL become `failed` and keep its unread Inputs for a replacement. `pending` sessions SHALL wait for slots again, and for a session left `starting` by the previous run the pool SHALL first store its successor and then fail it, so a listener of its `session.ended` already finds the successor; when the successor cannot be stored, the session SHALL still be failed. A session launched since this daemon start MUST NOT be failed, reopened or resumed, as *Scratch sweep at start* of `session-sandbox` says. Disposing the pool MUST stop agent processes without closing their sessions.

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
