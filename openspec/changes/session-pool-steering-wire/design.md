## Context

The steering path today, in `packages/session-pool/src`:

- `acp/v1/connection.ts` `steer`: sends `_session/steering` with the text blocks and the trace `_meta` (`metaOf`), then decodes the answer with `steeringOutcome`.
- `acp/v1/decode.ts` `steeringOutcome`: accepts only `steered` and `prompt-required`. Any other answer throws `"unexpected steering answer"`.
- `acp/turns.ts` `SessionTurns.#accept` and `#steer`:
  - `steered` → the result is `steered`.
  - Otherwise the Input is held, or a turn is started when the pool is already idle.
  - A thrown error turns steering off for the session (`onSteeringLost` logs a warning).
- `acp/session-runtime.ts` `#newTurns`: steering is on when `profile.steering === "ext"` and `initialize` advertised `_meta.steering.supported`.
- `domain/profiles.ts`: `pi` is `hold`, `opencode` and `claude` are `ext`, `default` is `ext`.
- `testing/fake-acp-agent.ts` `steeringAnswer`: answers the invented wire and ignores `_meta`.

The real wire, verified 2026-12-14 against adapter sources:

| Answer | Sent by | Meaning |
|---|---|---|
| `{outcome: "injected"}` | pi-acp, opencode, claude-agent-acp, codex-acp | the agent owns the steer |
| `{outcome: "promptRequired", reason: "noRunningTurn"}` | all of them, when the request opts in | nothing was given to the agent; the host sends `session/prompt` |
| `{outcome: "startedNewTurn"}` | claude-agent-acp, codex-acp, without the opt-in | the agent started a turn with the content |

- pi-acp (`crates/pi-acp/src/sessions.rs`) rejects any `idleBehavior` other than `promptRequired` with `-32602`.
- codex-acp also has an internal `failed` result, but it is mapped to a JSON-RPC error and never sent as an outcome.

## Goals / Non-Goals

**Goals:**
- Decode the three real outcomes. Send the opt-in on every steering request.
- Steer pi sessions. Hold Inputs on `default`, which covers codex-acp until #176.
- Make the fake agent and the tests speak only the real wire.
- Fail CI if pi-acp's answers drift.

**Non-Goals:**
- ACP v2 and its `messageId` read tracking (#159).
- A codex-acp profile (#176).
- Any pi-acp behaviour change.
- Read tracking changes.

## Decisions

**D1. Decoding stays in the v1 decoder.** It returns the pool's own outcome names: `steered`, `prompt-required` and `started-new-turn`.
- Wire names stay inside `acp/v1/`. The `TurnIo` / `AcpSessionProtocol` type gains `started-new-turn`.
- `reason` is accepted as an optional string and not interpreted.
  - pi-acp and claude send `noRunningTurn`.
  - A future reason must not become a protocol error that turns steering off for the whole session.
- Unknown `outcome` values remain a protocol error.
- Alternative: pass wire strings through to `turns.ts`. Rejected, because it leaks ACP v1 names into the turn machine, which #159 will feed from v2 as well.

**D2. The opt-in is added in `connection.ts` `steer`.**
- `_meta` becomes `{ ...traceMeta, steering: { idleBehavior: "promptRequired" } }`.
- Trace keys stay at the top level of `_meta`, as *Trace propagation to the agent* requires.
- The opt-in is constant for every request, so it lives in the protocol layer, not in profiles (no agent-specific code).
- Alternative: make it a profile flag. Rejected, because the contract says the host always sends it.

**D3. `startedNewTurn` in the turn machine.**
- While the pool's prompt is in flight, the result is `steered`.
  - The Input is not held. No second `session/prompt` is sent and no `turn-started` is emitted.
  - The turn ends when the running prompt returns, so the v1 read rule applies.
- If the pool is idle when the answer arrives (the prompt returned while the steer was in flight), the result is still `steered`. The Input is delivered and not held.
  - The adapter emits a `warning` update ("agent started a turn on its own").
  - The pool cannot observe the end of a turn it did not prompt on ACP v1, so no `turn-started` / `turn-ended` is emitted.
  - The Input stays delivered and unread until a later turn completes. It is never lost or duplicated.
- Steering stays on in both cases.
- This branch is reachable only for an agent that ignores the opt-in, so the simple, safe handling wins over tracking an invisible turn.

**D4. `promptRequired` keeps today's handling.** If the pool is still `running`, the Input goes to the inbox and is sent as the next prompt of the same turn. If the pool is `idle`, it starts a turn. Steering stays on.

**D5. Profiles.**
- `pi.steering = "ext"`; its comment about #157 is removed.
- `default.steering = "hold"`, with the comment "unverified agents hold Inputs to the turn boundary (P5); codex-acp v1 drops late steers (`trackSteerLanding`), its profile comes with #176".
- Profile selection is unchanged.

**D6. Fake ACP agent.**
- `steeringAnswer` answers `{outcome: "injected"}` during a turn and `{outcome: "promptRequired", reason: "noRunningTurn"}` when idle.
- A new scenario field `steeringIdle: "startedNewTurn"` makes it answer `startedNewTurn` instead, for the D3 tests.
- The fake rejects a steering request whose `_meta.steering.idleBehavior` is not `"promptRequired"` with `-32602`, as pi-acp does. A missing opt-in therefore turns steering off and the tests see it.
- A scenario field `steeringReply` (any JSON value) lets a test return a raw answer during a turn, for decode errors and `startedNewTurn`.
- The fake runs as `bun`, which selects `default` and now holds. Tests that expect steering launch through a symlink named `pi-acp` (`rig({ command: "pi-acp" })`, `linkBun`). The `tests/web` acceptance test seeds its agent the same way.

**D7. Recorded pi-acp exchange.**
- `packages/session-pool/src/testing/fixtures/pi-acp-steering.json` holds:
  - the pi-acp `initialize` result `_meta`;
  - one `_session/steering` request with its `injected` answer, during a turn;
  - one request with its `promptRequired` answer, while idle.
- It is captured from `crates/pi-acp` driven by its fake pi (`steer-turn.jsonl`).
- Two consumers keep it honest:
  - `acp/fixtures.test.ts` decodes it: `agentInfoOf` reports steering, and every answer decodes without error to the expected outcome.
  - A new test in `crates/pi-acp/tests/steering.rs` replays the recorded requests against the adapter and compares the answers with the file. A pi-acp drift then fails `cargo test`, and a decode drift fails `bun test`.
  - The fixture path is added to the `rust` paths filter in `.github/workflows/ci.yml`, so a fixture edit also runs `cargo test`.
- The Rust test is test-only. pi-acp behaviour is untouched, which keeps "pi-acp itself" out of scope.
- Alternative: a TS-only fixture. Rejected, because then a pi-acp drift would go unnoticed.

## Risks / Trade-offs

- [Agents on `default` lose steering.] → They keep turn-boundary delivery (no loss). A verified agent gets steering through its own profile (#176 and later).
- [D3 idle `startedNewTurn` leaves an agent turn the pool does not see: no slot is held and the read is delayed.] → Only an agent that ignores the opt-in can cause it. A warning makes it visible, and no Input is lost or duplicated.
- [Changing the fake's default answers touches every steering test.] → The touched tests are listed in tasks. The fake's refusal of a missing opt-in makes any test that bypasses the wire fail loudly instead of passing silently.
- [The recorded fixture may go stale if pi-acp changes on purpose.] → That is the intended failure. Update the fixture and the decoder together.
