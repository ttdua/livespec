## 1. Steering request, gate and advertise

Blocked by: none

- [x] 1.1 Add fixtures under `crates/pi-acp/tests/fixtures/` for a turn that pauses on `__wait_for__: "steer"` and scripted `steer` / `clear_queue` / `follow_up` responses (`queued`, `handled`, `success: false`)
- [x] 1.2 Write failing integration tests in a new `crates/pi-acp/tests/steering.rs`:
  - "Steering advertised" (in `tests/initialize.rs`);
  - "Steer a running turn", "Steer while idle", "Idle behaviour opt-in accepted", "Opt-in during a turn", "Several text blocks", "Prompt during a turn is still refused";
  - "Unsupported idle behaviour", "Empty prompt", "Unknown session", "Closed session", "Closed id after an adapter restart", "Resumed session is steerable again", "pi refuses the steer", "pi gone during a turn"
- [x] 1.3 Add the steering gate (`src/steering.rs`, `open` and `outstanding` behind a `tokio::sync::Mutex`) to the per-session `TurnState` in `src/turn.rs`:
  - `Sessions::start_prompt` opens it synchronously after `begin_turn`;
  - every exit path closes it with `finish` before answering, including the panic watcher (design D1)
- [x] 1.4 Add `Sessions::steer` in `src/sessions.rs`:
  - params validation (design D6) and the `closed` id set (design D5, updated by `close` and `resume`);
  - `steer` under the gate lock: `queued` counts as outstanding, `handled` is reported at once under the lock (design D3), and `Closed` or a refusal map as design D9;
  - `mark_closed` for a resume that closed a live session and then failed;
  - results `injected` / `promptRequired`
- [x] 1.5 Route `_session/steering` in `Adapter::handle_request` (`src/agent.rs`) and add top-level `_meta.steering.supported` to the `initialize` result (design D7)
- [x] 1.6 Make the group 1 tests pass; `cargo test -p pi-acp` green

## 2. Read signal and end-of-turn cleanup

Blocked by: 1

- [x] 2.1 Add fixtures for:
  - a steer taken mid-turn (user `message_start` / `message_end` after `__wait_for__: "steer"`);
  - a steer never taken;
  - `clear_queue` returning a follow-up;
  - a cancelled turn with a pending steer;
  - a turn whose `get_session_stats` goes unanswered, so the end-of-turn window stays open for 2 s;
  - a crash with a pending steer, then a second turn
- [x] 2.2 Write failing tests in `tests/steering.rs`:
  - "Steered message is reported when taken", "Steer consumed by an input handler", "Handled and queued steers in one turn";
  - "Steer not taken before the turn settles", "Follow-ups survive the cleanup", "Cancelled turn with a pending steer", "Turn without steers", "Steer after the turn's end began"
- [x] 2.3 In `Turn::stream` (`src/turn.rs`):
  - skip the turn's first user `message_end`;
  - for each later one, while `outstanding > 0`, send a `user_message_chunk` with its text and decrement under the gate lock (design D2). Keep `src/translator.rs` agent-only, or add a small helper there for the chunk
- [x] 2.4 Implement `SteeringGate::finish` and call it right after the stream ends, before the usage update and the prompt response. It closes the gate; when `outstanding > 0`, pi did not exit and the session is not closed, it:
  - calls `clear_queue` and sends any returned follow-ups back with `follow_up`;
  - logs failures without failing the turn (design D4)
- [x] 2.5 Make the group 2 tests pass; check that the existing `tests/turn_streaming.rs`, `tests/crash_resume.rs` and `tests/session_lifecycle.rs` stay green

## 3. Docs and gate

Blocked by: 2

- [x] 3.1 Update `crates/pi-acp/README.md`:
  - `initialize` result (`_meta.steering`);
  - a new "Steering" section with the wire shape, the outcomes, the `user_message_chunk` read signal, the end-of-turn cleanup, and the errors (`-32602`, `-32002`, `-32005`);
  - the known limits: `one-at-a-time` steering mode left unchanged, and the FIFO mapping with extension-injected user messages;
  - the Config options note (line ~127) that mentions steering
- [x] 3.2 Run `bun run check` and `cargo test --workspace`; fix lint and format findings

## 4. Iteration 2: withdraw the read signal and the end-of-turn cleanup

Blocked by: 3

- [x] 4.1 Remove the `user_message_chunk` for steered messages from `src/turn.rs` (`report_user_message`, `user_message_text`, `prompt_seen`) and from `SteeringGate::steer` (the `handled` chunk); a `handled` disposition still answers `injected`
- [x] 4.2 Remove the cleanup from `SteeringGate::finish` (`clear_queue`, `follow_up`, `outstanding`, `uncertain`, `take_one`); `finish` only closes the gate (token-checked); keep `finish` before the usage update and in the panic watcher
- [x] 4.3 Replace the obsolete tests and fixtures in `tests/steering.rs` (read signal, handled chunk, untaken cleared, follow-ups, cancelled cleanup, outstanding reset, timeout `uncertain` unit test) by:
  - "Late steer is kept for the next run" (no `clear_queue` on stdin, no `user_message_chunk` update, the next prompt runs on the same pid);
  - a check that no turn ever sends `clear_queue` or `follow_up`;
  - a `handled` steer answered `injected` with no update.
  Keep every scenario of the delta spec mapped to a test
- [x] 4.4 Update `crates/pi-acp/README.md` › Steering: drop the read signal and the cleanup; state that an `injected` steer is never dropped (next step, or the next run's start); keep the known limits that still hold (`one-at-a-time`, timeout may duplicate); drop the ones that no longer apply
- [x] 4.5 `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`; the steering suite 10 times in a row

## 5. Agent runtime contract

Blocked by: none

- [x] 5.1 Add the section "Agent runtime contract (decided)" to `docs/design/workbench/20-agents.md` as design D7 describes: principles P1–P6, the contract table (shared meaning and fallback per capability), the agent matrix with the codex-acp v1 deviation, and the roadmap (#162, then #158, #159; follow ACP PR #1261)
- [x] 5.2 `bun run format:check` and `bun run lint` pass for the doc

## 6. Iteration 3: verify warnings

Blocked by: 4

- [x] 6.1 Make pi-acp's RPC timeout overridable for tests only, following the `PI_ACP_TEST_PANIC_ON_PROMPT` precedent: `PI_ACP_TEST_RPC_TIMEOUT_MS` (read once; absent or invalid keeps 10 s); document it next to the other test variables in `crates/pi-acp/README.md` › Testing
- [x] 6.2 Black-box test `steer_timeout_is_a_runtime_failure`: a fixture whose `steer` is never answered, the adapter spawned with a short timeout; the steer answers `-32005`, the running turn still ends with one prompt response
- [x] 6.3 Extend `tests/real_pi.rs` (still `#[ignore]` + `PI_ACP_REAL_PI=1`) with `steer_reaches_a_running_real_pi_turn`: start a turn that runs a slow tool, steer it, assert `injected` and that the final answer reflects the steer; run it once against the local pi and record the result in apply.md
