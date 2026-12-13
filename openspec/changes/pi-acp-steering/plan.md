# pi-acp Steering Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/pi-acp/spec.md` and `design.md` (decisions D1 to D7); `brainstorm.md` for the contract C1, C2, C3, C5.
> Iteration 2 (Tasks 4 and 5) withdraws the read signal and the end-of-turn cleanup that Tasks 1 to 3 built (brainstorm Alternative A), and writes the agent runtime contract. Tasks 1 to 3 below are the iteration 1 record; where they conflict with Tasks 4 and 5, Tasks 4 and 5 win.

**Goal:** pi-acp serves `_session/steering` with the shared meaning of the reference adapters: it steers a running pi turn, never drops an `injected` steer, and adds nothing the host must rely on beyond the shared contract.

**Architecture:** A per-session steering gate in the turn state, behind a `tokio::sync::Mutex`, serializes `_session/steering` requests against the end of the turn (D1). `start_prompt` opens it synchronously. Every exit path, including the panic watcher, closes it with `SteeringGate::finish`. No read signal and no cleanup (D2): a late steer stays in pi's queue for the next run. Unknown and closed sessions are told apart by a `closed` id set in `Sessions` (D3).

**Tech Stack:** Rust (tokio, serde_json, `agent-client-protocol` v1 schema), the black-box test harness in `crates/pi-acp/tests/common`, and the fake pi `src/bin/fake_pi.rs` with JSONL fixtures.

## Global Constraints

- Wire shape as claude-agent-acp, codex-acp and opencode:
  - method `_session/steering`;
  - advertise `initialize` result top-level `"_meta": {"steering": {"supported": true}}`;
  - results `{"outcome": "injected"}` and `{"outcome": "promptRequired", "reason": "noRunningTurn"}`;
  - never `startedNewTurn`.
- Error codes: `-32602` (unknown id, invalid params), `-32002` (closed id), `-32005` (pi refused `steer`). `session/prompt` during a turn stays `-32003`.
- Never send `set_steering_mode`.
- No turn ever sends pi `clear_queue` or `follow_up`; no `session/update` is sent for a steered message.
- Agent runtime contract: every behaviour is checked against the reference adapters for meaning, not only wire shape (design D7).
- Gates: `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, `bun run check`.
- English in code, docs and commits; TDD (failing test first); skills `coding-standards` and `rust-best-practices`.

## Review Focus

- **A steer racing the turn's end** (`agent_settled` seen, usage pending): it must get `promptRequired` and must never reach pi. Test "Steer after the turn's end began" in Task 2.
- **A steer while the turn is starting** (gate open, `prompt` not yet acknowledged by pi): pi queues it and takes it after the prompt message. The read mapping must still skip only the prompt. Test `steer_right_after_prompt_is_reported_once` in Task 2: the fixture emits the prompt's user message, then the steer's.
- **`session/close` during a steered turn:** no `clear_queue` is sent to a dead pi and no frame follows the close. Covered by the existing `close_during_turn` tests staying green, plus an assertion in Task 2 that the stdin log has no `clear_queue` after close.
- **Respawn after a crash with steers outstanding:** the new turn starts with `outstanding = 0`. Test `outstanding_resets_after_crash` in Task 2.
- **Multi-line steered text** (template expansion changes it): the chunk carries pi's text, not the sent text. Test "Steered message is reported when taken" with a fixture whose user message text differs from the sent text.

---

## Review Focus (iteration 2)

- **A late steer after the last queue check:** it stays in pi's queue; the next prompt runs on the same pi and the stdin log has no `clear_queue`. Test "Late steer is kept for the next run" (Task 4).
- **A steer racing the turn's end:** still `promptRequired` and never sent to pi. The existing `steer_after_turn_end_began` stays green after `finish` loses its cleanup (Task 4).
- **A `handled` disposition:** answered `injected`, with no update (Task 4).
- **Stale code paths:** no `clear_queue`, `follow_up`, `user_message_chunk` or `take_one` is left in `crates/pi-acp/src`. Use a grep assertion in the Task 4 validation step.
- **Docs drift:** the README and `20-agents.md` say the same about `injected` (Tasks 4 and 5).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `initialize` result `_meta` | modified | `{"protocolVersion":1, "agentCapabilities":{…unchanged}, "agentInfo":{…}, "authMethods":[], "_meta":{"steering":{"supported":true}}}` | yes |
| `_session/steering` request params | new | `{"sessionId": string, "prompt": ContentBlock[] (non-empty, at least one text block), "_meta"?: null \| {"steering"?: null \| {"idleBehavior"?: "promptRequired"}}}`; unknown keys ignored | yes |
| `_session/steering` result | new | `{"outcome":"injected"}` \| `{"outcome":"promptRequired","reason":"noRunningTurn"}` | yes |
| `_session/steering` errors | new | `-32602` unknown id or invalid params (message names the field); `-32002` closed id with `data: {"sessionId"}` (same as `session_not_found`); `-32005` pi refused `steer` (message from `RuntimeError::CommandFailed`) | yes |
| `session/update` `user_message_chunk` for steers | withdrawn in iteration 2 | not sent | yes |
| `SteeringGate` (`src/steering.rs`) | new, modified in iteration 2 | `pub struct SteeringGate { inner: tokio::sync::Mutex<GateState> }`, `GateState { open: bool, turn: u64 }`. Methods:<br>• `async fn open(&self) -> u64`: sets `open = true`, increments `turn`, returns it as the turn's token;<br>• `async fn steer(&self, runtime: &PiRuntime, message: &str) -> SteerOutcome`: sends `steer` under the lock only when open;<br>• `async fn finish(&self, token: u64)`: closes the gate unless `token` is stale. No cleanup, no `outstanding`, no `take_one`, no `uncertain` | no |
| `SteerOutcome` | new | `enum SteerOutcome { NotRunning, Injected, Refused(RuntimeError) }`; `queued` and `handled` are both `Injected`; `Closed` from pi maps to `NotRunning` (D6) | no |
| `SteerRequest` + `parse_steer_request` (`src/steering.rs`) | new | `pub struct SteerRequest { pub session_id: String, pub message: String }`; `pub fn parse_steer_request(params: Value) -> Result<SteerRequest, AcpError>` (D6; message = `prompt_text` of the blocks) | no |
| `TurnState.steering` | modified | `pub steering: SteeringGate` added to `TurnState` (`src/turn.rs`, `Default`) | no |
| `Sessions.closed` + `Sessions::steer` | modified | `closed: HashSet<String>`; `pub async fn steer(&self, params: Value) -> Result<Value, AcpError>`. `close` inserts, `insert` (resume) removes, and a resume that closed a live session and then failed inserts (`Sessions::mark_closed(id)`, called from `Adapter::session_resume`) | no |

---

## Task 1: Steering request, gate and advertise — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5, 1.6
**Difficulty:** Hard
**Blocked by:** none

**Files:**
- Create: `crates/pi-acp/src/steering.rs`, `crates/pi-acp/tests/steering.rs`, `crates/pi-acp/tests/fixtures/steer-turn.jsonl`, `crates/pi-acp/tests/fixtures/steer-refused.jsonl`
- Modify: `crates/pi-acp/src/main.rs` (module list), `src/turn.rs`, `src/sessions.rs`, `src/agent.rs`, `tests/initialize.rs`
- No change to `src/bin/fake_pi.rs`: it answers any scripted command and replays any event.

**Interfaces:**
- Produces: `SteeringGate`, `SteerOutcome`, `SteerRequest`, `parse_steer_request`, `TurnState.steering`, and `Sessions::steer` as in Contracts. Task 2 uses `SteeringGate::take_one` and `SteeringGate::finish`.

- [ ] **Step 1: Fixtures.**
  - `steer-turn.jsonl`:
    - `get_available_models` / `get_available_thinking_levels` / `get_state` as in `session-basic.jsonl`;
    - `{"on":"prompt","data":{"disposition":"started"}}`, `{"on":"steer","data":{"disposition":"queued"}}`, `{"on":"clear_queue","data":{"steering":[],"followUp":[]}}`, `get_session_stats`;
    - the turn is `[text_delta "working", {"__wait_for__":"steer"}, agent_settled]`.
  - `steer-two.jsonl`: the same, but the turn waits for two steers (`{"__wait_for__":"steer"}` twice) before settling.
  - `steer-guarded.jsonl`: the same, but the turn waits for `abort` (`{"__wait_for__":"abort"}`, then `agent_settled` aborted). Tests that send a rejected steer during a turn finish it with `session/cancel`.
  - `steer-refused.jsonl`: the same, with `{"on":"steer","error":"extension commands are not allowed"}`.
- [ ] **Step 2: Failing tests in `tests/steering.rs`** (helpers: `start` as in `turn_streaming.rs`, and `steer(p, id, session, blocks, meta) -> Value` returning the response frame):
  - `steer_running_turn_is_injected`: prompt id 3, read the first update, steer id 4 with `[{"type":"text","text":"use the staging database"}]`. Collect frames until both 3 and 4 answered: id 4 has result `{"outcome":"injected"}` and arrives before id 3; id 3 has `stopReason: "end_turn"`; there is exactly one response with id 3. `stdin_lines` contains `{"type":"steer","message":"use the staging database"}` before `get_session_stats`.
  - `steer_idle_requires_prompt`: steer with no turn → `{"outcome":"promptRequired","reason":"noRunningTurn"}`; `stdin_types` has no `steer`; `p.assert_no_frame_soon()`.
  - `steer_idle_with_opt_in`: the same with `_meta: {"steering":{"idleBehavior":"promptRequired"}}`.
  - `steer_opt_in_or_null_meta_during_turn_is_injected` (`steer-two.jsonl`): two steers during one turn, one with the opt-in and one with `"_meta": null` → both `injected`.
  - `steer_joins_text_blocks`: blocks `a`, an image, `b` → stdin has `steer` with message `"a\nb"`.
  - `prompt_during_turn_still_refused`: existing behaviour (`-32003`) asserted in this file next to a successful steer.
  - `steer_unsupported_idle_behavior` (`"startNewTurn"`) → `-32602`, no `steer` on stdin.
  - `steer_empty_prompt` (`steer-guarded.jsonl`, `[]` during a turn) → `-32602`; no `steer` on stdin; `session/cancel` then ends the turn with `cancelled`.
  - `steer_unknown_session` (`"nope"`) → `-32602`.
  - `steer_closed_session` (open, `session/close`, steer) → `-32002`, `data: {"sessionId": id}`.
  - `steer_closed_id_after_restart`: close, drop the adapter, spawn a new adapter, steer the old id → `-32602`.
  - `steer_after_resume_is_injected`: close, `session/resume` (fixture with `messageCount: 1`), prompt, steer → `injected`.
  - `steer_refused_by_pi` (`steer-refused.jsonl`) → `-32005` whose message contains `extension commands are not allowed`; the turn ends `end_turn`.
  - `steer_after_pi_exit_requires_prompt`: fixture turn `[text_delta, {"__exit_gate__":true}]`. Steer after the prompt response of the crashed turn, before any new prompt → `promptRequired`; the next `session/prompt` respawns pi. The D9 `Closed` → `NotRunning` mapping inside an open gate is a unit test in `src/steering.rs` (a `PiRuntime` whose process has exited).
  - In `tests/initialize.rs`, `initialize_advertises_steering`: `result["_meta"]["steering"]["supported"] == true`.
- [ ] **Step 3: Run** `cargo test -p pi-acp --test steering --test initialize`. Expected: FAIL (method not found, no `_meta`).
- [ ] **Step 4: Implement `src/steering.rs`:**
  - `parse_steer_request` per D6. Error messages name the field: `sessionId`, `prompt`, `_meta.steering.idleBehavior`.
  - `SteeringGate` per Contracts. `steer` holds the lock across `runtime.call("steer", json!({"message": message}))`:
    - `disposition: "handled"` → `Handled`;
    - `queued` → `Queued` and `outstanding += 1`;
    - `RuntimeError::Closed` → `NotRunning`;
    - any other error → `Refused`.
  - Unit tests in the module cover `parse_steer_request`: every invalid case of D6, a `null` `_meta`, `null` `steering`, the opt-in.
- [ ] **Step 5: Gate lifecycle.**
  - Add `TurnState.steering` (`src/turn.rs`).
  - In `Sessions::start_prompt`, call `session.turn.steering.open().await` right after `begin_turn` succeeds (and after a successful respawn), before spawning the turn, and pass the returned token to the `Turn` (new field `steer_token: u64`).
  - In `Turn::run`, call `self.state.steering.finish(self.steer_token, &self.runtime, &self.sink, pi_exited)` on every result before `drop(lease)`; `drive` returns `pi_exited` with its outcome.
  - The panic watcher in `start_prompt` captures `Arc<TurnState>`, the runtime and the token, and calls `finish(token, .., false)` before it answers. The token makes a late call a no-op if a newer turn already opened the gate.
  - Unit tests in `src/steering.rs` cover the gate: `finish` with a stale token is a no-op, `open` resets `outstanding`, and `take_one` stops at 0.
- [ ] **Step 6: `Sessions` (`src/sessions.rs`):**
  - add the `closed: HashSet<String>` field;
  - `close` inserts into it on success, and `insert` removes the id;
  - `steer(params)`:
    - parse first (invalid → `-32602`);
    - unknown and not closed → `-32602` with the message `unknown session: <id>`;
    - closed → `session_not_found`;
    - otherwise `session.turn.steering.steer(&session.runtime, &session.sink, &message)`;
    - map `NotRunning` → the `promptRequired` result, `Queued` / `Handled` → `injected`, `Refused(e)` → `AcpError::from(e)`.
  - In `Adapter::session_resume`, when `close_if_open` returned true and the spawn then fails, call `sessions.mark_closed(&session_id)`.
- [ ] **Step 7: `src/agent.rs`:** route `"_session/steering" => self.sessions.steer(params).await` in `handle_request`, and add the top-level `"_meta": {"steering": {"supported": true}}` to the `initialize` JSON.
- [ ] **Step 8: Run** `cargo test -p pi-acp`. Expected: PASS, with every existing test green.
- [ ] **Step 9: Run** `cargo clippy -p pi-acp --all-targets -- -D warnings && cargo fmt --all -- --check`. Expected: clean.
- [ ] **Step 10: Commit** `feat(pi-acp): steer a running turn through _session/steering`.

---

## Task 2: Read signal and end-of-turn cleanup — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: fixtures `steer-taken.jsonl`, `steer-untaken.jsonl`, `steer-followup.jsonl`, `steer-cancel.jsonl`, `steer-handled-mixed.jsonl`, `steer-late.jsonl`, `steer-crash.jsonl`
- Modify: `crates/pi-acp/src/turn.rs`, `crates/pi-acp/src/steering.rs` (the `handled` chunk, the cleanup in `finish`), `crates/pi-acp/tests/steering.rs`. No fake-pi change.

**Interfaces:**
- Consumes: `SteeringGate::{take_one, finish}`, the turn's `steer_token` and `TurnState.steering` from Task 1.
- Produces: nothing for later tasks.

- [ ] **Step 1: Fixtures.** Every turn emits the prompt's own user message first (`{"type":"message_end","message":{"role":"user","content":[{"type":"text","text":"<prompt>"}]}}`), as real pi does.
  - `steer-taken`: after `__wait_for__: "steer"`, emit a user `message_end` with text `use the staging database (expanded)`, then assistant text, then `agent_settled`.
  - `steer-untaken`: settle with no user message after the steer.
  - `steer-followup`: like `steer-untaken`, with `clear_queue` → `{"steering":["x"],"followUp":["summarize at the end"]}` and `{"on":"follow_up","data":{"disposition":"queued"}}`.
  - `steer-cancel`: `__wait_for__: "steer"`, then `__wait_for__: "abort"`, then `agent_settled` with `aborted: true`.
  - `steer-handled-mixed`: the `steer` responses are `handled`, then `queued`; the turn waits for two steers, then settles.
  - `steer-late`: a turn that settles at once, and no `get_session_stats` entry, so the fake pi never answers it and the turn waits up to `STATS_TIMEOUT` (2 s) after `agent_settled`.
  - `steer-crash`: turn 1 is `[{"__wait_for__":"steer"}, {"__exit_gate__":true}]`. The respawned stub replays from turn 1 again, so the second turn also waits for a steer; this time the exit gate file is gone, so the fixture then emits a user `message_end` for the steer and settles.
- [ ] **Step 2: Failing tests in `tests/steering.rs`:**
  - `steered_message_is_reported_when_taken` → exactly one `user_message_chunk`, with text `use the staging database (expanded)`, before the prompt response; no chunk with the prompt's text; no `clear_queue` on stdin.
  - `steer_right_after_prompt_is_reported_once`: steer sent right after the prompt request, before any update → one chunk.
  - `handled_steer_is_reported_at_once` → a `user_message_chunk` with the sent text arrives before the steer response (it is sent under the gate lock) and before the prompt response; no `clear_queue`.
  - `handled_and_queued_steers` → one chunk (the handled one); `clear_queue` sent once.
  - `untaken_steer_is_cleared` → `clear_queue` on stdin before `get_session_stats`; no `user_message_chunk`; `stopReason: "end_turn"`.
  - `followups_survive_cleanup` → stdin order `clear_queue`, then `follow_up` with message `summarize at the end`, then `get_session_stats`.
  - `cancelled_turn_clears_pending_steer` → `clear_queue` present, no chunk, `stopReason: "cancelled"`.
  - `turn_without_steers_sends_no_cleanup` (reuse `turn-text-thinking.jsonl`) → `stdin_types` has no `clear_queue` and no `user_message_chunk` update.
  - `steer_after_turn_end_began` (`steer-late`): send the prompt, wait with `wait_for_file_contains(stdin_log, "get_session_stats")`, then steer → `promptRequired`; stdin has no `steer`.
  - `close_during_steered_turn_sends_no_cleanup` → after `session/close`, no `clear_queue` on stdin, and no frame for the session after the close response except the prompt response.
  - `outstanding_resets_after_crash` (`steer-crash`): steer turn 1 (pi exits), prompt again, steer turn 2 → exactly one `user_message_chunk` in turn 2, and the second pid's stdin log has no `clear_queue`.
- [ ] **Step 3: Run** `cargo test -p pi-acp --test steering`. Expected: the new tests FAIL.
- [ ] **Step 4: `Turn::stream` (`src/turn.rs`):** track `prompt_seen: bool`, and put the user-message branch in a helper `report_user_message(&mut self, event: &Value, prompt_seen: &mut bool)`.
  - On `message_end` with `message.role == "user"`: the first one sets `prompt_seen` and is not reported.
  - A later one is reported only if `self.state.steering.take_one().await`: send `SessionUpdate::UserMessageChunk(ContentChunk::new(ContentBlock::Text(TextContent::new(<joined text blocks of message.content>))))` through `self.sink.send`.
  - A text helper `user_message_text(message: &Value) -> String` lives next to `prompt_text`, with a unit test.
- [ ] **Step 5: `SteeringGate::steer`:** for `handled`, send the `UserMessageChunk` with the sent text through `sink` before releasing the lock.
- [ ] **Step 6: `SteeringGate::finish`:** implement the cleanup from Contracts. Log failures as `pi-acp: steer cleanup failed: …` without failing the turn.
  - Move the `finish` call in `Turn::drive` to right after the stream ends, before `send_usage_update`, so `steer_after_turn_end_began` sees a closed gate during the stats wait.
  - The `handled` and error paths and `Turn::run` keep calling it; `finish` on an already-closed gate is a no-op.
- [ ] **Step 7: Run** `cargo test -p pi-acp`. Expected: PASS, including `turn_streaming`, `crash_resume`, `session_lifecycle`, `extension_ui` and `telemetry`.
- [ ] **Step 8: Run** clippy and fmt as in Task 1. Expected: clean.
- [ ] **Step 9: Commit** `feat(pi-acp): report taken steers and clear untaken ones at turn end`.

---

## Task 3: Docs and gate — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Easy
**Blocked by:** Task 2

**Files:**
- Modify: `crates/pi-acp/README.md`

**Interfaces:**
- Consumes: the Contracts table (wire shapes to document).

- [ ] **Step 1: README updates.**
  - In `## \`initialize\` result`, add `_meta.steering`.
  - Add a `## Steering` section after `## Config options` covering:
    - the request, results and errors from Contracts;
    - `user_message_chunk` as the read signal;
    - the end-of-turn cleanup (a steer with no chunk was not read, so send it again);
    - known limits: pi's `one-at-a-time` steering mode is left unchanged, and an extension that injects user messages during a steered turn can shift the read mapping by one.
  - In the Config options note (line ~127), point to the new section.
  - Add the new error uses to `## Errors`.
- [ ] **Step 2: Run** `cargo fmt --all -- --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace && bun run check`. Expected: all pass.
- [ ] **Step 3: Commit** `docs(pi-acp): document _session/steering`.

---

## Task 4: Withdraw the read signal and the end-of-turn cleanup — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4, 4.5
**Difficulty:** Normal
**Blocked by:** Task 3

**Files:**
- Modify: `crates/pi-acp/src/steering.rs`, `src/turn.rs`, `src/sessions.rs`, `tests/steering.rs`, `README.md`
- Delete (if unused afterwards): fixtures `steer-taken.jsonl`, `steer-untaken.jsonl`, `steer-followup.jsonl`, `steer-cancel.jsonl`, `steer-handled-mixed.jsonl`, `steer-crash-outstanding.jsonl`, `steer-handled.jsonl`
- Create: fixture `steer-late.jsonl` (reuse if it fits: the turn settles without pi taking the steer, then a second turn)

**Interfaces:**
- Produces: `SteeringGate`, `SteerOutcome` as in Contracts (iteration 2 shapes).

- [ ] **Step 1: Tests first.**
  - Rewrite `tests/steering.rs` to the delta spec.
  - Add `late_steer_is_kept_for_the_next_run`: prompt id 3, steer id 4 (`injected`), turn 3 settles without a user message; prompt id 5 runs.
    - Assert no `clear_queue` and no `follow_up` on stdin.
    - Assert no `user_message_chunk` update in either turn.
    - Assert one pid in `logs_by_pid`.
  - Add `handled_steer_is_injected_without_update`.
  - Add `no_turn_sends_cleanup_commands`: one test over the fixtures used, asserting stdin never contains `clear_queue` or `follow_up`.
  - Delete the tests of withdrawn behaviour.
- [ ] **Step 2: Run** `cargo test -p pi-acp --test steering`. Expected: the new tests FAIL, because the cleanup still runs.
- [ ] **Step 3: Shrink `SteeringGate` to the Contracts shape.**
  - Remove `report_user_message`, `user_message_text` and `prompt_seen` from `turn.rs`, and update the `finish` call sites.
  - Remove the `handled` chunk.
  - Unit tests in `steering.rs`: stale token is a no-op; `Closed` maps to `NotRunning`; `handled` maps to `Injected`.
- [ ] **Step 4: Update README › Steering** per 4.4.
- [ ] **Step 5: Run** the gates of 4.5, plus `! grep -rnE "clear_queue|follow_up|user_message_chunk|take_one|uncertain" crates/pi-acp/src` (expected: no match).
- [ ] **Step 6: Commit** `refactor(pi-acp): keep injected steers in pi's queue instead of clearing them`.

---

## Task 5: Agent runtime contract — implements 5

**Covers:** 5.1, 5.2
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `docs/design/workbench/20-agents.md`

- [ ] **Step 1: Write the section** "Agent runtime contract (decided)" after "Input while an agent is running".
  - Contents as design D7 lists.
  - The `session-pool` facts come from the merged code (`packages/session-pool/src/acp/v1/decode.ts`, `src/domain/profiles.ts`). It decodes steering answers as `steered` / `prompt-required`, which no real adapter sends, and it sends no `idleBehavior`. Record this as the first roadmap item: #162 `session-pool-steering-wire`; #42 stays closed.
- [ ] **Step 2: Run** `bun run format:check && bun run lint`. Expected: pass.
- [ ] **Step 3: Commit** `docs(design): add the agent runtime contract`.

---

## Task 6: Verify warnings — implements 6

**Covers:** 6.1, 6.2, 6.3
**Difficulty:** Normal
**Blocked by:** Task 4

**Files:**
- Modify: `crates/pi-acp/src/runtime.rs` (timeout source), `crates/pi-acp/tests/steering.rs`, `crates/pi-acp/tests/real_pi.rs`, `crates/pi-acp/README.md`
- Create: fixture `crates/pi-acp/tests/fixtures/steer-silent.jsonl` (`steer` not scripted, so the fake pi never answers it; the turn waits for `abort`)

**Interfaces:**
- Produces: `fn rpc_timeout() -> Duration` in `runtime.rs`, replacing direct uses of `RPC_TIMEOUT` in `call`, `send` and `reap`.
  - It reads `PI_ACP_TEST_RPC_TIMEOUT_MS` once (`OnceLock`).
  - An absent, empty, zero or non-numeric value gives `RPC_TIMEOUT` (10 s).

- [ ] **Step 1: Unit tests for `rpc_timeout_from(value: Option<&str>) -> Duration`.** This is a pure helper behind `rpc_timeout`:
  - `None`, `""`, `"0"` and `"abc"` give 10 s;
  - `"200"` gives 200 ms.
- [ ] **Step 2: Black-box test `steer_timeout_is_a_runtime_failure`.**
  - Spawn with `PI_ACP_TEST_RPC_TIMEOUT_MS=300` and `steer-silent.jsonl`.
  - Prompt id 3, then steer id 4. The answer is an error with code `-32005` whose message names `steer`.
  - Then `session/cancel` ends turn 3 with `stopReason: cancelled`, and exactly one response has id 3.
- [ ] **Step 3: Run** the new tests and see them fail.
- [ ] **Step 4: Implement** the helper and the replacements, then run them and see them pass.
- [ ] **Step 5: Add `steer_reaches_a_running_real_pi_turn` to `real_pi.rs`.** Same opt-in guards; tool allowlist `["bash"]`.
  - Prompt: "Run the shell command `sleep 8 && echo first`, then tell me what it printed."
  - About 2 s after the first `tool_call` update, steer: "Also say the word BANANA in your final answer."
  - Assert the steer answer is `injected` and the prompt ends with `end_turn`.
  - Assert the concatenated `agent_message_chunk` text contains `BANANA`.
- [ ] **Step 6: README › Testing.** Document `PI_ACP_TEST_RPC_TIMEOUT_MS` as test-only, and the new real-pi test.
- [ ] **Step 7: Gates.** fmt, clippy `-D warnings`, `cargo test --workspace`, and the steering suite 10 times in a row.
- [ ] **Step 8: Commit** `test(pi-acp): cover the steer timeout and a real-pi steered turn`.

## Scenario → test (iteration 2)

- Steer a running turn → `steering::steer_running_turn_is_injected`
- Steer while idle → `steering::steer_idle_requires_prompt`
- Idle behaviour opt-in accepted → `steering::steer_idle_with_opt_in`
- Opt-in during a turn → `steering::steer_opt_in_or_null_meta_during_turn_is_injected`
- Several text blocks → `steering::steer_joins_text_blocks`
- Steer after the turn's end began → `steering::steer_after_turn_end_began`
- pi gone during a turn → unit `steering::tests::steer_to_a_gone_pi_in_an_open_gate_is_not_running`, plus `steering::steer_after_pi_exit_requires_prompt`
- Prompt during a turn is still refused → `steering::prompt_during_turn_still_refused`
- Late steer is kept for the next run → `steering::late_steer_is_kept_for_the_next_run`
- Unsupported idle behaviour → `steering::steer_unsupported_idle_behavior`
- Empty prompt → `steering::steer_empty_prompt`
- Unknown session → `steering::steer_unknown_session`
- Closed session → `steering::steer_closed_session`
- Closed id after an adapter restart → `steering::steer_closed_id_after_restart`
- Resumed session is steerable again → `steering::steer_after_resume_is_injected`
- pi refuses the steer → `steering::steer_refused_by_pi`
- Supported pi, pi missing, pi too old, pi version unreadable → existing `initialize::*` tests
- Steering advertised → `initialize::initialize_advertises_steering`
- pi refuses the steer (timeout path of D6) → `steering::steer_timeout_is_a_runtime_failure` (iteration 3)

## Scenario → test (iteration 1, superseded)


- Steer a running turn → `steering::steer_running_turn_is_injected`
- Steer while idle → `steering::steer_idle_requires_prompt`
- Idle behaviour opt-in accepted → `steering::steer_idle_with_opt_in`
- Opt-in during a turn → `steering::steer_opt_in_or_null_meta_during_turn_is_injected`
- Several text blocks → `steering::steer_joins_text_blocks`
- Steer after the turn's end began → `steering::steer_after_turn_end_began`
- pi gone during a turn → unit test `steering::tests::steer_to_a_gone_pi_in_an_open_gate_is_not_running` (renamed during apply) (the open-gate case), plus `steering::steer_after_pi_exit_requires_prompt` (black-box, after the crashed turn answered)
- Prompt during a turn is still refused → `steering::prompt_during_turn_still_refused` (and the existing `turn_streaming::prompt_during_turn_is_rejected`)
- Unsupported idle behaviour → `steering::steer_unsupported_idle_behavior`
- Empty prompt → `steering::steer_empty_prompt`
- Unknown session → `steering::steer_unknown_session`
- Closed session → `steering::steer_closed_session`
- Closed id after an adapter restart → `steering::steer_closed_id_after_restart`
- Resumed session is steerable again → `steering::steer_after_resume_is_injected`
- pi refuses the steer → `steering::steer_refused_by_pi`
- Steered message is reported when taken → `steering::steered_message_is_reported_when_taken`
- Steer consumed by an input handler → `steering::handled_steer_is_reported_at_once`
- Handled and queued steers in one turn → `steering::handled_and_queued_steers`
- Steer not taken before the turn settles → `steering::untaken_steer_is_cleared`
- Follow-ups survive the cleanup → `steering::followups_survive_cleanup`
- Cancelled turn with a pending steer → `steering::cancelled_turn_clears_pending_steer`
- Turn without steers → `steering::turn_without_steers_sends_no_cleanup`
- Supported pi → existing `initialize::initialize_advertises_capabilities_with_supported_pi`
- Steering advertised → `initialize::initialize_advertises_steering`
- pi missing → existing `initialize::initialize_fails_when_pi_missing`
- pi too old → existing `initialize::initialize_fails_when_pi_too_old`
- pi version unreadable → existing `initialize::initialize_fails_when_version_unparseable`
- Text and thoughts stream → existing `turn_streaming::text_and_thoughts_stream_before_end_turn`
- Tool call lifecycle → existing `turn_streaming::bash_tool_lifecycle_statuses`
- Prompt while a turn runs → existing `turn_streaming::prompt_during_turn_is_rejected`
