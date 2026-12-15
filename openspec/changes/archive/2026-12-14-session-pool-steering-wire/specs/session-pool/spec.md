## MODIFIED Requirements

### Requirement: Turns and steering
The adapter SHALL keep at most one prompt in flight per session. An Input delivered to an idle session SHALL start a turn with `session/prompt`. An Input delivered while a turn runs SHALL be `steered`: when the profile allows steering and the agent advertises `_meta.steering.supported`, it SHALL be sent with `_session/steering` and taken at the agent's next step; otherwise it SHALL be held and sent, with every other held Input, as the next `session/prompt` as soon as the running prompt returns, within the same turn. A turn SHALL emit one `turn-started` and one `turn-ended`, whose usage is summed over its prompts.

Every `_session/steering` request MUST carry `_meta.steering.idleBehavior: "promptRequired"`, next to the trace values. The adapter SHALL read the steering answer as follows; each of these answers SHALL keep steering on for the session:
- `{"outcome": "injected"}`: the agent owns the Input; the result is `steered`.
- `{"outcome": "promptRequired"}`, with any `reason`: the agent took nothing. While the adapter's prompt still runs, the Input SHALL be held for the next `session/prompt` of the same turn; when the session is idle, the Input SHALL start a turn.
- `{"outcome": "startedNewTurn"}`: the agent started a turn with the Input itself. The result SHALL be `steered`, the Input SHALL count as delivered, and the adapter MUST NOT send it again in a `session/prompt`. While the adapter's prompt still runs, that turn SHALL end when the prompt returns. When the session is already idle, the adapter SHALL emit a `warning` update and emit no `turn-started` for that turn.

Any other answer, or an error answer, SHALL turn steering off for the rest of the session, hold Inputs to the turn boundary, and log a warning that steering is unavailable.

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

### Requirement: Input delivery through the pool
Enqueueing an Input for a pool session SHALL store it through the Input queue and then schedule delivery to that session with waking allowed; the pool SHALL watch every live session so reads are recorded. The pool SHALL accept an optional milestone with an Input, its kind (`phase`, `gate` or `answer`) and milestone id, and record it with the Input; the application code that produces a phase transition, a gate decision or the answer to a stuck report or scope decision passes it.

#### Scenario: Input reaches a running session at its next step
- **WHEN** a turn of a pool session on the `pi` profile runs on the fake ACP agent with steering, and a `signal` is enqueued for it
- **THEN** the fake receives the signal's text through `_session/steering` before the turn ends, and the Input is `delivered`, then `read` when the turn completes

### Requirement: Agent profile contents
Each agent profile SHALL declare as data the agent names it accepts from `initialize`, its steering, usage source, skill delivery method (none keeps the agent row's), read-only enforcement and, when livespec can launch it by default, a launch value of label, command and arguments, with the values of the scenarios below; per-role mode, environment and metadata are defined by the requirements that follow. An agent without its own profile is unverified, so the `default` profile MUST hold Inputs to the turn boundary.

#### Scenario: pi profile values
- **WHEN** the `pi` profile is read
- **THEN** it accepts `pi-acp`, with steering `ext`, usage `pi-meta`, delivery `flag`, read-only enforcement `exclude` and launch label `pi (pi-acp)`, command `pi-acp` and no arguments, and names no session mode and no environment variables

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
