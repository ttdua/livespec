# Session Pool Steering Wire Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/session-pool/spec.md` and `design.md` (decisions D1–D7).

**Goal:** The session pool speaks the real `_session/steering` wire (`injected`, `promptRequired`, `startedNewTurn`, opt-in `idleBehavior`), steers pi sessions, and holds Inputs on unverified agents.

**Architecture:**
- The v1 decoder maps wire outcomes to pool outcome names (`steered`, `prompt-required`, `started-new-turn`). The connection adds the opt-in to `_meta`, and `SessionTurns` acts on the three outcomes.
- Profiles flip `pi` to `ext` and `default` to `hold`.
- The fake ACP agent speaks only the real wire. A pi-acp exchange recorded as JSON is checked from both sides: decode in `bun test`, replay in `cargo test`.

**Tech Stack:** TypeScript on Bun (`bun:test`, valibot, `@agentclientprotocol/sdk`), Rust (`crates/pi-acp`, `cargo test`).

## Global Constraints

- Bun only. Pin exact versions. No new dependency.
- English for code, comments and commits. Follow `coding-standards` and `ddd-standards`. TDD: write the failing test first.
- Lint is strict for production code. No new suppression.
- Every `_session/steering` request `_meta` holds the trace keys at its top level and `steering: { idleBehavior: "promptRequired" }`.
- Wire outcome strings appear only inside `acp/v1/` and `testing/` (design D1).
- pi-acp production code is not changed (out of scope). Only `crates/pi-acp/tests/` gets a test.

## Review Focus

1. **A `promptRequired` answer with an unknown `reason`** (not `noRunningTurn`) must still decode and must not turn steering off. Test 1.1 covers `{outcome:"promptRequired", reason:"somethingNew"}`.
2. **A late `startedNewTurn` after `close()`.** The session closes while the steer is in flight and the answer is `started-new-turn`. The result must be the existing "session is closed" refusal, with no warning emitted after close. Test 2.1.
3. **The idempotency map must not resend after `started-new-turn`.** Delivering the same Input id again returns `steered` and sends nothing. Test 2.1.
4. **`steering.idleBehavior` alongside an empty trace `_meta`.** With the no-op propagator, `_meta` is exactly `{steering:{idleBehavior:"promptRequired"}}` and holds no trace keys. Test 1.1.
5. **A fake-agent test that forgets `command: "pi-acp"`** would pass while silently not steering. The fake refuses a request without the opt-in, and the steering tests assert `_session/steering` was received. Task 3.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `SteeringOutcome` (`acp/protocol.ts`) | new | `type SteeringOutcome = "steered" \| "prompt-required" \| "started-new-turn"` | no (package-internal) |
| `AcpSessionProtocol.steer` | modified | `steer(sessionId: string, blocks: readonly string[], meta: RequestMeta): Promise<SteeringOutcome>`. The sent `_meta` is `{ ...meta, steering: { idleBehavior: "promptRequired" } }` | no |
| `TurnIo.steer` (`acp/turns.ts`) | modified | `steer(blocks: readonly string[]): Promise<SteeringOutcome>` | no |
| `steeringOutcome` (`acp/v1/decode.ts`) | modified | `steeringOutcome(answer: unknown): SteeringOutcome \| undefined`. Accepts `{outcome:"injected"}`, `{outcome:"promptRequired", reason?: string}`, `{outcome:"startedNewTurn"}`; extra keys are ignored | no |
| `STEERING_IDLE_META` (`acp/v1/connection.ts`) | new | `const STEERING_IDLE_META = { steering: { idleBehavior: "promptRequired" } } as const` | no |
| Profile values (`domain/profiles.ts`) | modified | `PI.steering = "ext"`; `DEFAULT.steering = "hold"` | yes (spec *Agent profile contents*) |
| Fake scenario fields (`testing/fake-acp-agent.ts` `scenarioSchema`) | new | `steeringReply?: unknown` (raw answer returned during a turn instead of `injected`) (steeringIdle dropped in apply: no test needs it; idle startedNewTurn is covered by scripted SessionTurns tests) | no (test support) |
| `pi-acp-steering.json` (`packages/session-pool/src/testing/fixtures/`) | new | `{ "source": string, "initializeMeta": object, "exchanges": [{ "state": "running" \| "idle", "request": { "prompt": ContentBlock[], "_meta": object }, "answer": object }] }` | no (shared test fixture, read by TS and Rust) |

---

## Task 1: Steering wire in the ACP v1 layer — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/session-pool/src/acp/protocol.ts`, `packages/session-pool/src/acp/v1/decode.ts`, `packages/session-pool/src/acp/v1/connection.ts`, `packages/session-pool/src/acp/turns.ts` (type only)
- Test: `packages/session-pool/src/acp/v1/connection.test.ts`

**Interfaces:**
- Produces: `SteeringOutcome`, `steeringOutcome`, `AcpSessionProtocol.steer`, and the `TurnIo.steer` type (see Contracts).

- [ ] **Step 1: Write the failing tests** in `connection.test.ts`. Replace "extension request reaches the agent".
  - "steering request carries the trace values and the idle opt-in":
    - The handler records params and answers `{outcome:"injected"}`.
    - `await c.steer("s1", ["hello"], {"sentry-trace":"T"})` → `"steered"`.
    - Params equal `{sessionId:"s1", prompt:[{type:"text",text:"hello"}], _meta:{"sentry-trace":"T", steering:{idleBehavior:"promptRequired"}}}`.
  - "steering opt-in is sent without trace values": with meta `{}`, `_meta` equals `{steering:{idleBehavior:"promptRequired"}}`.
  - "real steering answers decode", table-driven over `steeringOutcome`:
    - `{outcome:"injected"}` → `"steered"`.
    - `{outcome:"promptRequired", reason:"noRunningTurn"}`, `{outcome:"promptRequired"}` and `{outcome:"promptRequired", reason:"somethingNew"}` → `"prompt-required"`.
    - `{outcome:"startedNewTurn"}` → `"started-new-turn"`.
    - `{outcome:"steered"}`, `{outcome:"prompt-required"}`, `{}`, `null` and `"injected"` → `undefined`.
  - "an unknown steering answer is a protocol error": the handler answers `{outcome:"steered"}`, so `c.steer(...)` rejects with an `AcpRequestError`.
- [ ] **Step 2: Run** `bun test packages/session-pool/src/acp/v1/connection.test.ts`. Expected: FAIL. The new answers decode to `undefined`, and `_meta` lacks `steering`.
- [ ] **Step 3: Implement.**
  - Add `SteeringOutcome` to `protocol.ts` and use it in `AcpSessionProtocol.steer` and `TurnIo.steer`.
  - In `decode.ts`, `steeringAnswer` becomes a `v.variant("outcome", …)` over the three wire objects (`reason: v.optional(v.string())`). Map them in `steeringOutcome`.
  - In `connection.ts` `steer`, send `_meta: { ...meta, ...STEERING_IDLE_META }`. Prompt requests still use `metaOf`.
- [ ] **Step 4: Run** `bun test packages/session-pool/src/acp/v1` and `bun run typecheck`. Expected: PASS.
  - `turns.ts` compiles with the widened type. Its `=== "steered"` check is unchanged until Task 2.
- [ ] **Step 5: Commit** `feat(session-pool): decode the real _session/steering answers and send the idle opt-in`.

---

## Task 2: startedNewTurn in the turn machine — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Modify: `packages/session-pool/src/acp/turns.ts`
- Test: `packages/session-pool/src/acp/turns.test.ts` (the `describe("SessionTurns")` scripted part, and the `scripted()` helper type switched to `SteeringOutcome`)

**Interfaces:**
- Consumes: `SteeringOutcome`, `TurnIo.steer` (Task 1).
- Produces: `SessionTurns` behaviour per design D3 and D4. The public methods are unchanged.

- [ ] **Step 1: Write the failing tests** in `describe("SessionTurns")`:
  - "a started-new-turn answer during a running prompt is steered once":
    - Deliver `a` (started), then `s.steer = async () => "started-new-turn"`, then deliver `b` → `"steered"`.
    - `s.answer()`. Then `s.prompts` equals `[["a"]]`, with exactly one `turn-started` and one `turn-ended`.
    - Delivering `b` again (same id) → `"steered"`, and `s.steers` has length 1.
  - "a started-new-turn answer after the prompt returned warns and starts no turn":
    - The steer callback calls `s.answer()`, awaits `Bun.sleep(0)`, and returns `"started-new-turn"`. The result is `"steered"`.
    - `updates` has one `{kind:"warning"}`, one `turn-started` and one `turn-ended`. `s.prompts` equals `[["a"]]`, and `turns.state()` is `"idle"`.
  - "a prompt-required answer during a running prompt holds the Input":
    - Deliver `a`, then `s.steer = async () => "prompt-required"` (the prompt is not answered), then deliver `b` → `"steered"`.
    - `s.answer()`, then `s.prompts` equals `[["a"],["b"]]`; `s.answer()` again; exactly one `turn-started` and one `turn-ended`.
  - "steering stays on after prompt-required and started-new-turn":
    - After each of those answers (separate tests or a loop), a later Input during a new running turn calls `io.steer` again, so `s.steers` grows.
  - "closed while a started-new-turn steer is in flight is refused":
    - The steer callback calls `turns.close()` and returns `"started-new-turn"`. `deliver` rejects with "session is closed", and no `warning` is emitted after close.
- [ ] **Step 2: Run** `bun test packages/session-pool/src/acp/turns.test.ts -t SessionTurns`. Expected: FAIL. `started-new-turn` is held today and later sent in a prompt.
- [ ] **Step 3: Implement.**
  - `#steer(input)` returns `SteeringOutcome | "lost"`. On an error it still sets `#steering = false`, calls `onSteeringLost`, and returns `"lost"`.
  - In `#accept`:
    - Check closed after the steer, as today, before the outcome switch (so no warning is emitted after close).
    - `steered` → `"steered"`.
    - `started-new-turn` → if `#phase === "idle"`, emit `{kind:"warning", message:"agent started a turn on its own for a steered Input"}`. In both phases return `"steered"`.
    - `prompt-required` or `lost` → today's fallthrough (start when idle, else inbox).
- [ ] **Step 4: Run** `bun test packages/session-pool/src/acp/turns.test.ts -t SessionTurns`. Expected: PASS. The existing "a prompt-required answer starts a turn with the Input" also passes.
- [ ] **Step 5: Commit** `feat(session-pool): treat startedNewTurn as delivered without a second prompt`.

---

## Task 3: Profiles and the fake agent on the real wire — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:**
- Modify: `packages/session-pool/src/domain/profiles.ts`, `packages/session-pool/src/testing/fake-acp-agent.ts`
- Test: `packages/session-pool/src/domain/profiles.test.ts`, `packages/session-pool/src/acp/turns.test.ts` (the fake-agent `describe`), `packages/session-pool/src/acp/contract.test.ts`, `tests/web/session-pool-acceptance.test.ts`, `tests/web/support/sessions.ts`; shared helper `linkFakeAgent(dir: string, name: string): Promise<string>` in `packages/session-pool/src/testing/fake-agent.ts` (a symlink `name` → `process.execPath` in `dir`, exported from `testing/index.ts`, replacing `acp/test-support.ts` `linkBun`; changed in apply review to avoid a duplicate helper)

**Interfaces:**
- Consumes: Task 1 wire, Task 2 turn behaviour.
- Produces: the fake scenario field `steeringReply` (Contracts), and the profile values.

- [ ] **Step 1: Profiles, test first.**
  - In `profiles.test.ts`: `pi.steering` is `"ext"` (was `hold`) and `other.steering` (default) is `"hold"`.
  - New test "codex-acp selects the default profile, which holds": `profileFor(agent("/usr/local/bin/codex-acp"))` (the file's local `agent` helper) has name `default` and steering `hold`.
  - Run `bun test packages/session-pool/src/domain/profiles.test.ts`. Expected: FAIL.
- [ ] **Step 2: Implement profiles.**
  - Set `PI.steering = "ext"` and remove the #157 comment.
  - Set `DEFAULT.steering = "hold"`, replacing its comment with: "Unverified agents hold Inputs to the turn boundary; codex-acp on ACP v1 drops a steer that lands after its turn ends (`trackSteerLanding`), its profile comes with #176".
  - Rerun. Expected: PASS.
- [ ] **Step 3: Fake agent on the real wire.** In `fake-acp-agent.ts` `steeringAnswer(state, params)`:
  - Throw `steeringError` as today.
  - If `params._meta?.steering?.idleBehavior !== "promptRequired"`, throw `RequestError.invalidParams(undefined, "only promptRequired is supported")` (code `-32602`).
  - When idle, return `{outcome:"promptRequired", reason:"noRunningTurn"}`.
  - During a turn, keep the `hold: "steer"` finish. Return `scenario.steeringReply ?? {outcome:"injected"}`.
  - Add both fields to `scenarioSchema` (`steeringReply: v.optional(v.unknown())`).
- [ ] **Step 4: Fake-agent turn tests** in `turns.test.ts` `describe("ACP adapter: turns over the fake agent")`. Every steering test passes `{ command: "pi-acp" }` to `open`.
  - "Steering agent takes the Input at its next step": use `propagator: { inject: () => ({"sentry-trace":"T"}) }`. Assert `r.received("_session/steering")[0]?.params` matches `{_meta:{"sentry-trace":"T", steering:{idleBehavior:"promptRequired"}}}`, along with the existing assertions.
  - "Steering stays on after an injected answer":
    - Turns `[{hold:true}]`. Deliver `a`, `b` and `c`; both later results are `steered`.
    - `r.received("_session/steering")` has length 2, `promptTexts(r)` equals `[["a"]]` before `r.finish()`, and `r.logs` has no "steering unavailable" entry.
  - "Agent-started turn is not prompted again":
    - Scenario `{capabilities:{steering:true}, steeringReply:{outcome:"startedNewTurn"}, turns:[{hold:true}]}`. Deliver `a`, then `b` → `steered`.
    - `r.finish()`, then exactly one `turn-ended`. `promptTexts(r)` equals `[["a"]]`.
  - "Unknown steering answer holds Inputs":
    - `steeringReply:{outcome:"steered"}`, turns `[{hold:true},{}]`. Deliver `a`, `b` and `c`.
    - One `_session/steering`. After finish, `promptTexts(r)` equals `[["a"],["b","c"]]`. `r.logs` has "steering unavailable".
  - "Steering error answer holds Inputs": rename the existing "a steering error falls back to holding" and set `steeringError: -32602`. Assert the log entry carries `code: -32602`.
  - Replace "a steering agent on the pi profile is held" with "codex-acp holds Inputs":
    - `{ command: "codex-acp" }`, steering advertised, turns `[{hold:true},{}]`. No `_session/steering`.
    - After finish, `promptTexts(r)` equals `[["a"],["b"]]`.
  - "Prompt continues the daemon trace": add `{command:"pi-acp"}` and assert `r.received("_session/steering")` has length 1 before its `_meta` check, so a silent skip fails.
  - Run `bun test packages/session-pool/src/acp/turns.test.ts`. Expected: PASS.
- [ ] **Step 5: Contract and acceptance.**
  - `contract.test.ts`: pass `{ command: "pi-acp" }` to `rig`.
  - `tests/web/session-pool-acceptance.test.ts` "Input reaches a running session at its next step":
    - Seed the pool agent with `command: await linkFakeAgent(world.dir, "pi-acp")` and `args: fake.args` (the pool agent check runs the command, which resolves through the symlink as `rig` already relies on).
    - The other acceptance tests keep `fake.command`.
  - Run `bun test packages/session-pool tests/web/session-pool-acceptance.test.ts`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(session-pool): steer pi sessions, hold unverified agents, fake agent on the real wire`.

---

## Task 4: Recorded pi-acp steering exchange — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Normal
**Blocked by:** Task 1 (the decoder). It can run in parallel with Tasks 2–3: none of them edits `testing/fixtures/`, `acp/fixtures.test.ts`, `acp/v1/connection.ts` or `crates/pi-acp/`.

**Files:**
- Create: `packages/session-pool/src/testing/fixtures/pi-acp-steering.json`
- Test: `packages/session-pool/src/acp/fixtures.test.ts`, `crates/pi-acp/tests/steering.rs`
- Modify: `.github/workflows/ci.yml` (add `packages/session-pool/src/testing/fixtures/pi-acp-steering.json` to the `rust` paths filter, so a fixture edit runs `cargo test`; then run `bun test tests/repo/ci.test.ts`)
- Modify: `packages/session-pool/src/acp/v1/connection.ts` (export `STEERING_IDLE_META` only; no behaviour change)

**Interfaces:**
- Consumes: `steeringOutcome`, `agentInfoOf` (`acp/v1/decode.ts`), and the `crates/pi-acp/tests/common` helpers (`fake_pi_env`, `AdapterProcess`, `env_refs`, `call`, `initialize_params`, `temp_dir`, `open_session`, `request`, `frames_until_response`, `fixture_path`; extend the `use common::{…}` list in `steering.rs` to match) and the local `start_turn`.
- Produces: the `pi-acp-steering.json` format (Contracts).

- [ ] **Step 1: Capture.**
  - Run pi-acp against fake pi fixture `steer-turn.jsonl`. A throwaway `#[ignore]` print of the frames in `steering.rs` is fine, as long as it is removed before commit.
  - Write the JSON:
    - `source` (the provenance field): "pi-acp <crate version>, crates/pi-acp fake pi steer-turn.jsonl, 2026-12-14".
    - `initializeMeta`: `{"steering":{"supported":true}}`.
    - `exchanges`:
      - `running`: request prompt `[{type:"text",text:"use the staging database"}]` with `_meta` `{steering:{idleBehavior:"promptRequired"}}`, answer `{outcome:"injected"}`.
      - `idle`: the same `_meta`, answer `{outcome:"promptRequired", reason:"noRunningTurn"}`.
- [ ] **Step 2: Rust replay test**, written first and expected to pass against the current adapter. In `steering.rs`, add `recorded_exchange_matches_pi_acp`:
  - Read `../../packages/session-pool/src/testing/fixtures/pi-acp-steering.json` relative to `CARGO_MANIFEST_DIR` and parse it with `serde_json` (already a dev dependency; no new crate).
  - Assert the `initialize` result `_meta` equals `initializeMeta`. `spawn_initialized` discards the initialize frame, so initialize inline with the existing public helpers: `let env = fake_pi_env(&dir, &fixture_path("steer-turn.jsonl")); let mut p = AdapterProcess::spawn(&env_refs(&env)); let init = call(&mut p, 1, "initialize", initialize_params());` then compare `init["result"]["_meta"]`. No `common/mod.rs` change.
  - Open a session. For the `idle` exchange, send the request with the session id and assert `result == answer`.
  - Start a turn with `start_turn`, send the `running` exchange, and assert the answer frame `result == answer`. Then drain the prompt response.
  - Run `cargo test -p pi-acp --test steering recorded_exchange`. Expected: PASS. If it fails, the capture is wrong; fix the JSON, not pi-acp.
- [ ] **Step 3: TS decode test.** In `fixtures.test.ts`, add "Recorded pi-acp exchange decodes":
  - Read the JSON from `new URL("../testing/fixtures/pi-acp-steering.json", import.meta.url)` with `readFileSync` + `JSON.parse` and parse it with a valibot schema of the fixture format (no JSON-module import exists in the repo yet).
  - `agentInfoOf({protocolVersion:1, _meta: initializeMeta} as InitializeResponse).steering` is `true`.
  - `exchanges.map(e => steeringOutcome(e.answer))` equals `["steered","prompt-required"]`, in running/idle order.
  - Also assert that every `request._meta` equals the opt-in that `connection.ts` sends: compare with `STEERING_IDLE_META`, exported for the test.
  - Run `bun test packages/session-pool/src/acp/fixtures.test.ts`. Expected: PASS after Task 1. Show that it fails against the pre-Task-1 decoder by temporarily checking `steeringOutcome({outcome:"injected"})`, or note that Task 1's tests already proved that.
- [ ] **Step 4: Commit** `test(session-pool): recorded pi-acp steering exchange checked by bun and cargo`.

---

## Task 5: Gate — implements 5

**Covers:** 5.1
**Difficulty:** Easy
**Blocked by:** Task 3, Task 4

**Files:** none planned; only the fixes the gate requires, within the files of Tasks 1–4.

- [ ] **Step 1:** Run `bun run check`. Expected: typecheck, lint, format, test and build all pass.
- [ ] **Step 2:** Run `cargo fmt --all -- --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test -p pi-acp`. Expected: PASS.
- [ ] **Step 3:** If anything was fixed, commit `chore(session-pool): steering wire gate fixes`.

---

## Scenario → test

**Turns and steering**
- Steering agent takes the Input at its next step → `acp/turns.test.ts` "Steering agent takes the Input at its next step" (Task 3).
- Steering stays on after an injected answer → `acp/turns.test.ts` "Steering stays on after an injected answer" (Task 3).
- Idle answer starts a turn with the Input → `acp/turns.test.ts` SessionTurns "a prompt-required answer starts a turn with the Input" (existing, kept), plus `acp/v1/connection.test.ts` "real steering answers decode" (Task 1). Scripted on purpose: on the fake agent the steer-lands-while-idle race is not deterministic.
- Idle answer during a running prompt holds the Input → `acp/turns.test.ts` SessionTurns "steering stays on after prompt-required and started-new-turn" and "a prompt-required answer during a running prompt holds the Input" (Task 2).
- Agent-started turn is not prompted again → `acp/turns.test.ts` "Agent-started turn is not prompted again" (Task 3) and SessionTurns "a started-new-turn answer during a running prompt is steered once" (Task 2).
- Agent-started turn on an idle session is delivered once → SessionTurns "a started-new-turn answer after the prompt returned warns and starts no turn" (Task 2).
- Unknown steering answer holds Inputs → `acp/turns.test.ts` "Unknown steering answer holds Inputs" (Task 3).
- Steering error answer holds Inputs → `acp/turns.test.ts` "Steering error answer holds Inputs" (Task 3).
- Agent without steering gets the Input at the turn boundary → `acp/turns.test.ts` "Agent without steering gets the Input at the turn boundary" (existing).
- Recorded pi-acp exchange decodes → `acp/fixtures.test.ts` "Recorded pi-acp exchange decodes" (Task 4).
- Recorded exchange matches pi-acp → `crates/pi-acp/tests/steering.rs` `recorded_exchange_matches_pi_acp` (Task 4).

**Input delivery through the pool**
- Input reaches a running session at its next step → `tests/web/session-pool-acceptance.test.ts` "Input reaches a running session at its next step" (Task 3).

**Agent profile contents**
- pi profile values → `domain/profiles.test.ts` pi case (Task 3).
- opencode profile values → `domain/profiles.test.ts` opencode case (existing).
- Claude profile values → `domain/profiles.test.ts` claude case (existing).
- default profile values → `domain/profiles.test.ts` default case (Task 3).
- codex-acp holds Inputs → `domain/profiles.test.ts` "codex-acp selects the default profile, which holds" and `acp/turns.test.ts` "codex-acp holds Inputs" (Task 3).
