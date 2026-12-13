## Context

`brainstorm.md` sets the contract (C1 to C5) and why. This document covers how pi-acp implements it.

Facts from pi 1.10.0 (`pi-coding-agent/dist`) and the current crate:

- RPC `steer {message}` answers `{disposition: "queued" | "handled"}` once the message is in pi's steering queue, or once an input handler consumed it.
- pi takes steers at the start of a run and after each step (`agent-loop.js` `getSteeringMessages`), one per step in the default `one-at-a-time` mode.
- A taken steer is emitted as `message_start` / `message_end` with `role: "user"`, the same events as the turn's own prompt message.
- `clear_queue` empties both of pi's queues and returns `{steering: [text], followUp: [text]}`.
- pi handles RPC commands concurrently, so a `steer` sent while `prompt` is pending is fine.
- `steer` and `follow_up` only enqueue (`pi-agent-core` `agent.js` `steer` / `followUp`): an idle pi starts no run for them. A run takes queued steers at its start, after its own prompt message (`agent-loop.js`), so a steer written to pi just before `prompt` is still taken after the prompt message.
- pi-acp dispatches every request except `session/prompt` on the read loop (`transport.rs` `handle_line` → `Adapter::handle_request`).
- A turn holds a `TurnLease` from `EventHub::begin_turn` until it answers (`turn.rs` `Turn::run`). `EventHub.busy` is the "turn running" flag.
- `Sessions` forgets a session on close, so unknown and closed sessions both give `-32002` today.
- The translator ignores `message_start` / `message_end`.

## Goals / Non-Goals

**Goals:**
- C1 to C5 as agreed, with the wire shape of claude-agent-acp, codex-acp and opencode.
- No steer acknowledged as `injected` is ever left in pi's queue after its turn ends, and a steered message is reported once, when pi takes it.
- Hermetic tests with the fake pi.

**Non-Goals:**
- ACP v2, the client side, editing steers, changing pi's steering mode, image content in steers (text blocks only, like `session/prompt` today).

## Decisions

### D1. A per-session steering gate serializes steers against the turn's end
`TurnState` (already shared between a session and its turns) gains a steering gate behind a `tokio::sync::Mutex`: `{open: bool, outstanding: usize}`.

- `Sessions::start_prompt` opens the gate synchronously, right after `begin_turn` succeeds and before the turn task is spawned. A `_session/steering` read from the next line therefore always sees the turn. If that steer reaches pi before `prompt`, pi only queues it and takes it after the prompt message.
- `open` resets `outstanding` to 0, so nothing carries over from an earlier turn or a crashed pi.
- `_session/steering` locks the gate. If it is closed, the answer is `promptRequired`. If it is open, the request sends `steer` to pi and waits for pi's acknowledgement, still holding the lock, then counts the steer as outstanding and answers `injected`.
- At the end of the turn, on every path (settled, `handled` prompt, prompt error, pi exited), the turn calls `SteeringGate::finish`. `finish` locks the gate, closes it, takes `outstanding` and releases the lock, then runs the cleanup of D4 outside the lock. The closed flag alone keeps later steers out, so the cleanup RPCs never hold the read loop.
- `open` returns a per-turn token and `finish` ignores a stale one, so a late `finish` from a panicked turn cannot close the gate of a newer turn.
- A panicking turn is finished by the panic watcher in `start_prompt`, which already holds the session's `TurnState`, before it answers with the internal error.
- Holding the lock across the `steer` call means every steer that saw the gate open has reached pi's queue before the turn closes it. A steer arriving after the close gets `promptRequired`. So no steer can slip in between the turn's final check and the cleanup.
- Alternative rejected: reading `EventHub.busy` without a lock. A steer could check `busy`, the turn could settle, and the steer would then land in an idle pi's queue after being answered `injected`.

### D2. Read signal: user messages after the prompt, while steers are outstanding
In `Turn::stream`, a `message_end` with `role: "user"` is the prompt's own message the first time it appears in the turn. It is not reported.

- Every later `message_end` with `role: "user"` is a taken steer, as long as `outstanding > 0`. The turn sends a `user_message_chunk` with the message's text and decrements `outstanding` under the gate lock.
- The branch lives in a helper (`report_user_message`), so `stream` stays a dispatcher.
- The text is what pi took, after skill and prompt-template expansion. pi takes steers in FIFO order, so the k-th chunk of a turn belongs to the k-th steer.
- The steered text is not matched against what was sent: pi expands templates, so the text can differ.
- Alternative rejected: a pi-only `_meta` id on each steer. It is not part of the shared contract, and pi does not echo an id on the message anyway.

### D3. A steer consumed by an input handler counts as read
When pi answers `steer` with `disposition: "handled"`, an extension consumed the message and it will never be emitted.

- pi-acp answers `injected` and sends the `user_message_chunk` at once, without counting the steer as outstanding.
- The chunk is sent while the gate lock is still held (the gate's `steer` takes the session sink), so the turn cannot answer in between, and the chunk always precedes the prompt response.
- Reason: pi did take the message. Without the chunk the host would see it as unread and send it again to the same extension.

### D4. End-of-turn cleanup with `clear_queue`, only when needed
When the gate closes with `outstanding > 0`, pi has not exited and the session is not closed, `finish` calls `clear_queue` before the turn answers the prompt. This applies on every path, including a `handled` or failed prompt, where a steer may already sit in pi's queue. Turns with no outstanding steer send no extra command.

- `clear_queue` also empties pi's follow-up queue, which pi-acp never fills but an extension might. Any follow-up texts returned are queued again with `follow_up`. On an idle pi this only enqueues them, as before the cleanup.
- A failed `clear_queue` is logged and does not fail the turn.
- The cleared steers get no chunk, so the host sees them as unread.
- pi exiting mid-turn needs no cleanup: the queue died with the process.

### D5. Closed vs unknown sessions
`Sessions` remembers the ids closed by `session/close` in a `closed` set for the adapter's lifetime. A successful `session/resume` of the same id removes it from the set. An adapter restart starts with an empty set, so such ids are then unknown (`-32602`).

- `_session/steering` for a closed id answers like `session/prompt` does (`-32002`, `session_not_found`). An id that was never open answers `-32602`.
- Other methods keep their current errors.

### D6. Params validation
Invalid params are answered with `-32602`, and pi receives nothing:

- `sessionId` missing or not a string;
- `prompt` missing, not an array, or empty;
- no text block in `prompt`;
- `_meta.steering.idleBehavior` present and not `"promptRequired"`.

`_meta` may be absent or `null`. Text blocks are joined like `session/prompt` does (`prompt_text`).

### D7. Dispatch and advertise
- `Adapter::handle_request` routes `_session/steering` to `Sessions::steer`. It runs on the read loop like `session/set_config_option`; pi acknowledges `steer` at once, so the loop is not held.
- `initialize` adds a top-level `"_meta": {"steering": {"supported": true}}` next to `agentCapabilities`.
- Results: `{"outcome": "injected"}` and `{"outcome": "promptRequired", "reason": "noRunningTurn"}`. The full shape is in plan.md › Contracts.

### D8. Fake pi
The fake pi answers any command name from its fixture (`{"on": "<cmd>"}`), replays any JSON event in a `__turn__` block, logs stdin and has `__wait_for__`, so no new fake-pi feature is needed. Tests script:
- `steer` → `{disposition: "queued"}` (or `"handled"`);
- `clear_queue` → `{steering: [...], followUp: [...]}`;
- turns that emit a user `message_end` after `__wait_for__: "steer"`, or settle without one.

If a test still needs a new fake-pi feature, it stays test-only.

### D9. Steer to a pi that cannot take it
- The gate is open but `steer` fails with `RuntimeError::Closed`, because pi exited and the turn is about to end with the crash notice: answer `promptRequired` and count nothing. This window is short and covered by a unit test of the mapping, not by a black-box test. The client's `session/prompt` respawns pi, as Crash recovery defines.
- The `steer` call times out: pi may still queue the steer later. Answer `-32005` and mark the gate `uncertain`; `finish` then clears pi's queue even with `outstanding == 0`. `open` resets the mark.
- pi answers `steer` with `success: false`, for example because the message is an extension command: answer `-32005` with pi's error, the same mapping as other runtime failures, and count nothing.
- A `session/close` racing a steer closes the sink and kills pi. The steer then gets `promptRequired` or `-32002`, whichever comes first; both are correct for a closed session.
- A `session/resume` that closes a live session and then fails to spawn adds the id to `closed`, so a steer answers `-32002` like a prompt does.

## Risks / Trade-offs

- [The FIFO mapping of D2 breaks if an extension injects its own user message during a steered turn] → such a message is reported as a steer read only while `outstanding > 0`. The worst case is one Input marked read one step early. Recorded as a known limit in the README.
- [`one-at-a-time` makes several steers take several steps] → by design (pi's user setting is not touched); documented.
- [A turn ends with an `injected` steer cleared, and the host sends it again] → intended (dsh rule: unread Inputs are queued again). The cleared text never reached the model, so there is no duplicate.
- [Holding the gate lock across the `steer` call blocks the read loop if pi stalls] → the same exposure as `set_config_option` today. pi acknowledges `steer` without model work.
- [A steer written to pi before `prompt` while the prompt is then refused or handled] → it sits in pi's queue; `finish` on that path clears it, since it is outstanding.
- [The `closed` set grows with closed sessions] → it holds one string per closed session for the adapter's lifetime, which is small for a session pool. Accepted.

## Migration Plan

Additive. Clients that do not read `_meta.steering` see no change. Rollback is a revert.

## Open Questions

None.
