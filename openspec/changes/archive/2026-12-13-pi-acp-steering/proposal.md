## Why

An Input sent to a running pi session must reach it at the next step of the running turn (`20-agents.md` › Input while an agent is running). Today pi-acp answers a `session/prompt` sent during a turn with `-32003`, so `session-pool` can only hold the Input until the turn ends. claude-agent-acp, codex-acp and opencode already steer a running turn through `_session/steering`. pi-acp should serve the same ACP contract, wire shape and meaning, so livespec keeps one set of delivery rules for every agent runtime and can add more ACP coding agents later.

## What Changes

**Initialize**
- From: the `initialize` result carries no steering capability.
- To: it carries `_meta.steering = {supported: true}`, as claude-agent-acp, codex-acp and opencode do.
- Reason: clients detect steering support from this flag.
- Impact: non-breaking.

**`_session/steering` request (new)**
- Request `{sessionId, prompt, _meta?: {steering?: {idleBehavior?: "promptRequired"}}}`.
- While a turn runs, the text blocks go to pi as `steer`, and the result is `{outcome: "injected"}` at once. An `injected` steer is never dropped: pi takes it at its next step, or at the start of its next run if the turn settled first.
- While idle, the result is `{outcome: "promptRequired", reason: "noRunningTurn"}`, and pi receives nothing.
- Errors:
  - unknown session, invalid params or an unsupported `idleBehavior`: `-32602`;
  - closed session: the same error as `session/prompt` (`-32002`);
  - pi refused the steer: `-32005`.

**Unchanged**
- `session/prompt` during a turn still answers `-32003`.
- Turn streaming sends no update for steered messages; the host's read rule stays "read when the turn completes".
- pi's steering mode (`one-at-a-time`) is never changed, because `set_steering_mode` writes pi's global user settings.

**Agent runtime contract (docs)**
- `docs/design/workbench/20-agents.md` gains a section "Agent runtime contract". It sets out:
  - the meaning every ACP adapter livespec uses must keep;
  - the host fallback for each capability;
  - which reference agents deviate;
  - the rule that adapter behaviour is checked for meaning, not only wire shape.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `pi-acp`: "Initialize and pi discovery" adds the steering capability. New requirements cover `_session/steering` and its errors.

## Impact

- Code:
  - `crates/pi-acp`: dispatch (`agent.rs`), `sessions.rs` (steering request), `steering.rs` (gate) and `turn.rs` (gate lifecycle);
  - the fake pi fixtures and the integration tests under `crates/pi-acp/tests/`.
- Docs: `crates/pi-acp/README.md` (Steering section), and `docs/design/workbench/20-agents.md` (Agent runtime contract).
- APIs: new ACP extension method `_session/steering`, and new `_meta.steering` in the `initialize` result. No dependency changes.
- Follow-up outside this change: a new change for `session-pool` that:
  - decodes the shared steering answers (`injected` / `promptRequired`);
  - sends the `idleBehavior` opt-in;
  - turns on steering in the `pi` profile;
  - puts codex-acp v1 on `hold`.
