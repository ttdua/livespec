## ADDED Requirements

### Requirement: Session steering
The adapter SHALL serve `_session/steering {sessionId, prompt, _meta?}` with the wire shape of claude-agent-acp, codex-acp and opencode. While a turn runs it MUST send the prompt's text to pi as one `steer` and answer `{"outcome": "injected"}` once pi acknowledged it, without interrupting the turn. While idle, or once the turn has begun to finish, it MUST answer `{"outcome": "promptRequired", "reason": "noRunningTurn"}` and send pi nothing. It MUST NOT change pi's steering mode.

#### Scenario: Steer a running turn
- **WHEN** a turn is streaming and the client sends `_session/steering` with a text block `use the staging database`
- **THEN** pi receives `steer` with message `use the staging database` before the turn settles, the request is answered `{"outcome": "injected"}` before the prompt response, and the turn ends with exactly one prompt response

#### Scenario: Steer while idle
- **WHEN** no turn is running and the client sends `_session/steering`
- **THEN** the answer is `{"outcome": "promptRequired", "reason": "noRunningTurn"}`, pi receives no command, and no `session/update` is sent

#### Scenario: Idle behaviour opt-in accepted
- **WHEN** no turn is running and `_session/steering` carries `_meta.steering.idleBehavior: "promptRequired"`
- **THEN** the answer is `{"outcome": "promptRequired", "reason": "noRunningTurn"}`

#### Scenario: Opt-in during a turn
- **WHEN** a turn is streaming and `_session/steering` carries `_meta.steering.idleBehavior: "promptRequired"`, or `_meta: null`
- **THEN** pi receives `steer` and the answer is `{"outcome": "injected"}`

#### Scenario: Several text blocks
- **WHEN** a turn is streaming and `_session/steering` carries two text blocks and one image block
- **THEN** pi receives one `steer` whose message is the two texts joined as for `session/prompt`

#### Scenario: Steer after the turn's end began
- **WHEN** the turn has observed `agent_settled` and is still finishing (usage update) when `_session/steering` arrives
- **THEN** the answer is `{"outcome": "promptRequired", "reason": "noRunningTurn"}` and pi receives no `steer`

#### Scenario: pi gone during a turn
- **WHEN** a turn is streaming, pi has exited, and the client sends `_session/steering`
- **THEN** the answer is `{"outcome": "promptRequired", "reason": "noRunningTurn"}`, so the client's next `session/prompt` respawns pi as "Crash recovery" defines

#### Scenario: Prompt during a turn is still refused
- **WHEN** a turn is streaming and the client sends `session/prompt` for the same session
- **THEN** the adapter answers `-32003`, and `_session/steering` remains the way to reach the running turn

### Requirement: Injected steers are never dropped
A steer answered `injected` SHALL stay pi's to take: pi takes it at its next step, or, when the turn settled first, at the start of its next run. The adapter MUST NOT remove it from pi's queue and MUST NOT report it as a session update of its own.

#### Scenario: Late steer is kept for the next run
- **WHEN** a steer is answered `injected` and the turn settles before pi takes it, and the client then sends `session/prompt`
- **THEN** pi receives no `clear_queue`, no `session/update` is sent for the steer, and the next turn runs on the same pi process with the steer still in pi's queue

### Requirement: Session steering errors
The adapter SHALL reject a `_session/steering` request without sending pi anything:
- `-32602` for a session id this adapter never opened, or for invalid params;
- `-32002` for a session closed by `session/close`, until a `session/resume` of it succeeds;
- `-32005` when pi refuses the `steer` command.

Invalid params MUST mean: a missing or non-string `sessionId`, a `prompt` that is not a non-empty array with a text block, or an `idleBehavior` other than `"promptRequired"`.

#### Scenario: Unsupported idle behaviour
- **WHEN** `_session/steering` carries `_meta.steering.idleBehavior: "startNewTurn"`
- **THEN** the adapter answers `-32602` and pi receives nothing

#### Scenario: Empty prompt
- **WHEN** `_session/steering` carries `prompt: []` while a turn is streaming
- **THEN** the adapter answers `-32602`, pi receives no `steer`, and the turn is unaffected

#### Scenario: Unknown session
- **WHEN** `_session/steering` names a session id this adapter never opened
- **THEN** the adapter answers `-32602`

#### Scenario: Closed session
- **WHEN** a session was closed with `session/close` and the client then sends `_session/steering` for it
- **THEN** the adapter answers `-32002`, as `session/prompt` does for that id

#### Scenario: Closed id after an adapter restart
- **WHEN** a session was closed, the adapter restarted, and the client sends `_session/steering` for that id without resuming it
- **THEN** the adapter answers `-32602`

#### Scenario: Resumed session is steerable again
- **WHEN** a closed session is resumed with `session/resume`, a turn of it is streaming, and the client sends `_session/steering`
- **THEN** pi receives `steer` and the answer is `{"outcome": "injected"}`

#### Scenario: pi refuses the steer
- **WHEN** a turn is streaming and pi answers `steer` with `success: false`
- **THEN** the adapter answers `-32005` naming pi's error, the steer is not pending, and the turn is unaffected

## MODIFIED Requirements

### Requirement: Initialize and pi discovery
On `initialize`, the adapter SHALL locate pi through `PI_ACP_PI_BIN`, then `PATH`, then well-known install directories, and SHALL check that its version is at least 1.0.4. On success, it MUST answer protocol version 1 with `loadSession: false`, `sessionCapabilities.resume` and `sessionCapabilities.close` advertised, and `mcpCapabilities.http: true`. The result MUST also carry the top-level `_meta.steering = {"supported": true}`, next to `agentCapabilities`, advertising `_session/steering`.

#### Scenario: Supported pi
- **WHEN** the client sends `initialize` with `protocolVersion: 1` and pi 1.8.0 is found
- **THEN** the response carries `protocolVersion: 1`, `agentCapabilities.sessionCapabilities.resume`, `agentCapabilities.sessionCapabilities.close`, `agentCapabilities.mcpCapabilities.http: true` and `agentInfo.name: "pi-acp"`

#### Scenario: Steering advertised
- **WHEN** `initialize` succeeds
- **THEN** the result carries `_meta.steering.supported: true` at its top level

#### Scenario: pi missing
- **WHEN** no pi executable can be found
- **THEN** `initialize` fails with error code `-32001` and a message naming `PI_ACP_PI_BIN` and the install command

#### Scenario: pi too old
- **WHEN** the located pi reports version 1.0.3
- **THEN** `initialize` fails with error code `-32004` and a message stating that pi 1.0.4 or newer is required and the version found

#### Scenario: pi version unreadable
- **WHEN** the located pi prints a version that is not `major.minor.patch`
- **THEN** `initialize` fails with error code `-32004` and a message that includes the raw output
