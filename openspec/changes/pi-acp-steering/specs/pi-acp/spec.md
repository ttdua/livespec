## ADDED Requirements

### Requirement: Session steering
The adapter SHALL serve `_session/steering {sessionId, prompt, _meta?}` with the wire shape of claude-agent-acp, codex-acp and opencode. While a turn runs it MUST send the prompt's text to pi as one `steer` and answer `{"outcome": "injected"}` once pi acknowledged it, without interrupting the turn. While idle, or once the turn's end-of-turn cleanup began, it MUST answer `{"outcome": "promptRequired", "reason": "noRunningTurn"}` and send pi nothing. It MUST NOT change pi's steering mode.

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
- **WHEN** the turn has observed `agent_settled` and is still finishing (usage, cleanup) when `_session/steering` arrives
- **THEN** the answer is `{"outcome": "promptRequired", "reason": "noRunningTurn"}` and pi receives no `steer`

#### Scenario: pi gone during a turn
- **WHEN** a turn is streaming, pi has exited, and the client sends `_session/steering`
- **THEN** the answer is `{"outcome": "promptRequired", "reason": "noRunningTurn"}`, so the client's next `session/prompt` respawns pi as "Crash recovery" defines

#### Scenario: Prompt during a turn is still refused
- **WHEN** a turn is streaming and the client sends `session/prompt` for the same session
- **THEN** the adapter answers `-32003`, and `_session/steering` remains the way to reach the running turn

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

### Requirement: Steered message read
When pi takes a steered message into the running turn's context, the turn SHALL send one `user_message_chunk` with the text pi took, before the prompt response. A steer that pi reports as handled by an input handler MUST produce it at once. The turn's own prompt message (its first user message) and any user message emitted while no steer is pending MUST NOT produce it.

#### Scenario: Steered message is reported when taken
- **WHEN** a steer `use the staging database` is answered `injected`, and pi then takes it into the turn before settling
- **THEN** the client receives a `user_message_chunk` with text `use the staging database` before the prompt response, and no `user_message_chunk` for the turn's prompt

#### Scenario: Steer consumed by an input handler
- **WHEN** pi answers `steer` with disposition `handled`
- **THEN** the request is answered `injected`, the client receives a `user_message_chunk` with the steered text, and the turn's end sends no `clear_queue` for it

#### Scenario: Handled and queued steers in one turn
- **WHEN** during one turn a first steer is answered `handled` and a second `queued`, and the turn settles without pi taking the second
- **THEN** the client receives one `user_message_chunk`, for the first, and pi receives `clear_queue` at the turn's end

### Requirement: End-of-turn steer cleanup
When a turn ends, every steer answered `injected` during it that pi has not taken SHALL be removed from pi's queue before the prompt response, and MUST produce no `user_message_chunk`. A client therefore treats a steer with no `user_message_chunk` as unread. Removal MUST keep any follow-up messages pi held. A turn with no pending steer at its end MUST send pi no extra command, and nothing is removed when pi exited mid-turn.

#### Scenario: Steer not taken before the turn settles
- **WHEN** a steer is answered `injected` and the turn settles without pi taking it
- **THEN** pi receives `clear_queue` before the prompt response, the client receives no `user_message_chunk` for that steer, and the prompt response arrives with `stopReason: end_turn`

#### Scenario: Follow-ups survive the cleanup
- **WHEN** the cleanup's `clear_queue` returns a follow-up message `summarize at the end`
- **THEN** pi receives `follow_up` with message `summarize at the end` after the `clear_queue` answer and before the prompt response

#### Scenario: Cancelled turn with a pending steer
- **WHEN** a steer is answered `injected`, the client then sends `session/cancel`, and the turn settles aborted without pi taking the steer
- **THEN** pi receives `clear_queue`, no `user_message_chunk` is sent for the steer, and the prompt response carries `stopReason: cancelled`

#### Scenario: Turn without steers
- **WHEN** a turn runs and settles with no `_session/steering` request
- **THEN** pi receives no `clear_queue` and no `user_message_chunk` is sent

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

### Requirement: Turn streaming
For `session/prompt`, the adapter SHALL forward the text blocks to pi (other block types are ignored) and stream pi's events as `session/update` notifications until `agent_settled`. Then it SHALL answer the prompt with a stop reason. All updates of a turn MUST precede its response. The updates are:
- text deltas become `agent_message_chunk`;
- thinking deltas become `agent_thought_chunk`;
- tool executions become `tool_call` and `tool_call_update`, with a status of `pending`, `in_progress`, `completed` or `failed`;
- steered messages that pi takes become `user_message_chunk`, as the requirement "Steered message read" defines.

A `session/prompt` sent while a turn of the same session runs MUST be refused with `-32003`; `_session/steering` is the way to reach a running turn.

#### Scenario: Text and thoughts stream
- **WHEN** pi emits a thinking delta, then a text delta, then `agent_settled`
- **THEN** the client receives an `agent_thought_chunk` and an `agent_message_chunk` in that order, followed by the prompt response with `stopReason: end_turn`

#### Scenario: Tool call lifecycle
- **WHEN** pi runs a `bash` tool that succeeds
- **THEN** the client receives a `tool_call` with kind `execute`, then `tool_call_update` with status `in_progress`, then `tool_call_update` with status `completed` and the tool's text output

#### Scenario: Prompt while a turn runs
- **WHEN** the client sends `session/prompt` while a turn of the same session is still streaming
- **THEN** the adapter answers `-32003` and the running turn is unaffected
