## Why

An Input sent to a running pi session must reach it at the next step of the running turn (`20-agents.md` › Input while an agent is running). Today pi-acp answers a `session/prompt` sent during a turn with `-32003`, so `session-pool` can only hold the Input until the turn ends. claude-agent-acp, codex-acp and opencode already steer a running turn through `_session/steering`. pi-acp should serve the same ACP contract, so livespec applies one set of delivery rules to every agent runtime. Those rules come from dsh-superagent: an append-only Input log, read once taken into history, unread Inputs queued again.

## What Changes

**Initialize**
- From: the `initialize` result carries no steering capability.
- To: it carries `_meta.steering = {supported: true}`, as claude-agent-acp, codex-acp and opencode do.
- Reason: clients detect steering support from this flag.
- Impact: non-breaking.

**`_session/steering` request (new)**
- Request `{sessionId, prompt, _meta?: {steering?: {idleBehavior?: "promptRequired"}}}`.
- While a turn runs, the text blocks go to pi as `steer` and the result is `{outcome: "injected"}` at once.
- While idle, the result is `{outcome: "promptRequired", reason: "noRunningTurn"}` and pi receives nothing.
- Unknown session: `-32602`. Closed session: the same error as `session/prompt`. Invalid params or an unsupported `idleBehavior`: `-32602`.

**Turn streaming**
- From: a turn streams agent text, thoughts and tool calls only.
- To: when pi takes a steered message into the turn's context, the turn also sends a `user_message_chunk` with its text, before the prompt response. When the turn settles, any steer pi still holds is cleared from pi's queue and reported nowhere, so the client, which saw no `user_message_chunk` for it, sends it again later.
- Reason: the host needs an observable read and must never leave a handed-over Input unread inside the agent.
- Impact: non-breaking. A client that ignores `user_message_chunk` loses nothing.

**Unchanged**
- `session/prompt` during a turn still answers `-32003`.
- pi's steering mode (`one-at-a-time`) is never changed, since `set_steering_mode` writes pi's global user settings. Several steers in one turn reach pi one per step.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `pi-acp`:
  - "Initialize and pi discovery" adds the steering capability.
  - "Turn streaming" adds the `user_message_chunk` for steered messages and the end-of-turn cleanup.
  - A new requirement covers `_session/steering`.

## Impact

- Code: `crates/pi-acp` dispatch (`agent.rs`, `transport.rs`), `sessions.rs` (steering request), `turn.rs` and `translator.rs` (read signal, end-of-turn cleanup), the fake pi (`src/bin/fake_pi.rs`) and new fixtures and integration tests under `crates/pi-acp/tests/`.
- Docs: `crates/pi-acp/README.md` (steering section and the steering-mode limit).
- APIs: new ACP extension method `_session/steering`; new `_meta.steering` in the `initialize` result. No dependency changes.
- Follow-up outside this change: `inputs` and `session-pool` (#42) should use `user_message_chunk` as the read signal for steered Inputs, and queue again delivered Inputs that were cleared unread.
