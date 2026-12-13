## Context

`brainstorm.md` sets the contract (C1, C2, C3, C5) and why. This document covers how pi-acp implements it.

Facts from pi 1.10.0 (`pi-coding-agent/dist`) and the current crate:

- **Steer command.** RPC `steer {message}` answers `{disposition: "queued" | "handled"}` once the message is in pi's steering queue, or once an input handler consumed it.
- **When pi takes steers.** pi takes steers at the start of a run and after each step (`agent-loop.js` `getSteeringMessages`), one per step in the default `one-at-a-time` mode.
  - Before settling, pi checks its queues and continues the run while steers remain (`agent-session.js` `_runBeforeSettleBoundary`, `hasQueuedMessages`). So an `injected` steer is normally taken in the same run.
  - A steer that arrives after that last check stays queued. It is taken at the start of pi's next run, after that run's prompt message.
- **Idle pi.** `steer` only enqueues (`pi-agent-core` `agent.js` `steer`): an idle pi starts no run for it.
- **Concurrency.** pi handles RPC commands concurrently, so a `steer` sent while `prompt` is pending is fine.
- **Read loop.** pi-acp dispatches every request except `session/prompt` on the read loop (`transport.rs` `handle_line` → `Adapter::handle_request`).
- **Turn lease.** A turn holds a `TurnLease` from `EventHub::begin_turn` until it answers (`turn.rs` `Turn::run`).
- **Closed vs unknown.** Before this change, `Sessions` forgot a session on close, so unknown and closed sessions both gave `-32002`.

Reference adapters (sources read 2026-12-13): claude-agent-acp holds a steered turn until the steered work ran, and opencode keeps a late steer in its inbox for the next run. Both keep `injected` meaning "the agent owns the steer"; pi-acp follows them.

## Goals / Non-Goals

**Goals:**
- C1, C2, C3 and C5, with the wire shape and meaning of claude-agent-acp, codex-acp and opencode.
- Hermetic tests with the fake pi.
- The agent runtime contract written down in `20-agents.md`, so later adapters and profiles are checked against it.

**Non-Goals:**
- ACP v2 and the client side.
- Editing steers, or changing pi's steering mode.
- Image content in steers: text blocks only, like `session/prompt` today.
- A read signal or end-of-turn cleanup for steers (withdrawn, see brainstorm Alternative A).

## Decisions

### D1. A per-session steering gate serializes steers against the turn's end
`TurnState` gains a steering gate behind a `tokio::sync::Mutex`: `{open: bool, turn: u64}`.

- **Open.** `Sessions::start_prompt` opens the gate synchronously, right after `begin_turn` succeeds and before the turn task is spawned. A `_session/steering` read from the next line therefore always sees the turn. If that steer reaches pi before `prompt`, pi only queues it and takes it after the prompt message.
- **Steer.** `_session/steering` locks the gate:
  - closed: the answer is `promptRequired`;
  - open: the request sends `steer` to pi, waits for pi's acknowledgement while still holding the lock, and answers `injected`.
- **Close.** The turn calls `SteeringGate::finish` on every path: settled, `handled` prompt, prompt error, or pi exited.
  - `finish` closes the gate right after the stream ends, before the usage update, so a steer arriving while the turn finishes gets `promptRequired`.
  - A steer that saw the gate open has reached pi's queue before the gate closes, because the lock is held across the `steer` call.
- **Token.** `open` returns a per-turn token, and `finish` ignores a stale one. A late `finish` from a panicked turn cannot close the gate of a newer turn. The panic watcher in `start_prompt` also calls `finish`.
- **Alternative rejected:** reading the turn's busy flag without a lock. A steer could see the turn running, the turn could finish, and the steer would then land after the turn was answered, without the host knowing.

### D2. No read signal, no cleanup
pi-acp sends no update for a steered message and never clears pi's queue.

- A steer pi has not taken when the turn settles stays queued. pi takes it at the start of its next run, after that run's prompt message.
- The host's read rule ("read when the turn completes after delivery") stays exact for every adapter that keeps this meaning.
- Reason: brainstorm Alternative A, the shared contract.

### D3. Closed vs unknown sessions
`Sessions` remembers the ids closed by `session/close` in a `closed` set for the adapter's lifetime.

- A successful `session/resume` of the same id removes it from the set.
- A resume that closed a live session and then failed to spawn adds the id to the set.
- An adapter restart starts with an empty set, so such ids are then unknown.
- `_session/steering` answers a closed id like `session/prompt` does (`-32002`), and an id that was never open with `-32602`. Other methods keep their current errors.

### D4. Params validation
Invalid params are answered with `-32602`, and pi receives nothing:

- `sessionId` missing or not a string;
- `prompt` missing, not an array, or empty;
- no text block in `prompt`;
- `_meta.steering.idleBehavior` present and not `"promptRequired"`.

`_meta` may be absent or `null`. Text blocks are joined as `session/prompt` joins them (`prompt_text`).

### D5. Dispatch and advertise
- `Adapter::handle_request` routes `_session/steering` to `Sessions::steer`. It runs on the read loop like `session/set_config_option`.
- `initialize` adds a top-level `"_meta": {"steering": {"supported": true}}` next to `agentCapabilities`.
- Results: `{"outcome": "injected"}` and `{"outcome": "promptRequired", "reason": "noRunningTurn"}`. A `handled` disposition is also `injected`: pi took the message.

### D6. Steer to a pi that cannot take it
- **pi exited.** The gate is open but `steer` fails with `RuntimeError::Closed`, because pi exited. Answer `promptRequired`; the client's `session/prompt` respawns pi, as Crash recovery defines.
- **pi refused.** pi answers `steer` with `success: false`, for example for an extension command. Answer `-32005` with pi's error.
- **Timeout.** The `steer` call times out. Answer `-32005`. pi may still queue the steer, and it is then taken at the next step or the next run, as any `injected` steer is. The host treats `-32005` as a failed delivery and may send the Input again, so the model can see it twice. This is the same exposure as any RPC timeout and is documented in the README.
- **Close racing a steer.** A `session/close` racing a steer closes the sink and kills pi. The steer then gets `promptRequired` or `-32002`, whichever comes first.

### D7. Agent runtime contract document
`docs/design/workbench/20-agents.md` gains the section "Agent runtime contract (decided)". It holds:

- the principles:
  - business logic only in livespec;
  - a neutral port;
  - capabilities from `initialize` plus a declarative profile;
  - correctness from shared meaning only;
  - a safer fallback per capability;
  - meaning checks against at least two reference adapters;
- the contract table, giving the shared meaning and the fallback for each of: steer while running, steer while idle, read, effort mid-turn, resume, tool limits and usage;
- the agent matrix, including the codex-acp v1 deviation and its `hold` handling;
- the roadmap pointer: #162 `session-pool-steering-wire` (decode `injected` / `promptRequired`, send the `idleBehavior` opt-in, the `pi` profile on `ext`, codex v1 on `hold`), then #158 and #159.

## Risks / Trade-offs

- [A late steer waits in pi's queue until the next prompt] → the same as opencode's inbox. The host wakes idle sessions for every Input class except notices, so the next run follows soon. Documented in the README.
- [A late steer can be counted read before pi took it, by the host's rule "read when the turn completes"] → this is the shared ACP v1 rule; the model still reads it first thing in the next run. Exact read tracking comes with ACP v2 (`messageId`, #159).
- [`one-at-a-time` makes several steers take several steps] → by design, since pi's user setting is not touched; documented.
- [Holding the gate lock across the `steer` call blocks the read loop if pi stalls] → the same exposure as `set_config_option` today. pi acknowledges `steer` without model work.
- [The `closed` set grows with closed sessions] → one string per closed session for the adapter's lifetime. Accepted.

## Migration Plan

Additive. Clients that do not read `_meta.steering` see no change. Rollback is a revert.

## Open Questions

None for this change. The session-pool follow-up is in brainstorm.md › Open Questions.
