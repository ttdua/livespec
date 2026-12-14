## 1. Steering wire in the ACP v1 layer

Blocked by: none

- [ ] 1.1 `acp/v1/connection.test.ts`: failing tests that `steer` sends `_meta` with the trace keys at the top level plus `steering.idleBehavior: "promptRequired"`, and that the answers `injected`, `promptRequired` (with and without `reason`) and `startedNewTurn` decode to `steered`, `prompt-required` and `started-new-turn`; `{outcome: "steered"}`, `{outcome: "prompt-required"}` and a missing outcome throw
- [ ] 1.2 `acp/v1/decode.ts` `steeringOutcome`: decode the real wire (design D1); `acp/protocol.ts` and `acp/turns.ts` `TurnIo`: add `started-new-turn` to the steering outcome type
- [ ] 1.3 `acp/v1/connection.ts` `steer`: merge the steering opt-in into the request `_meta` next to the trace values (design D2)

## 2. startedNewTurn in the turn machine

Blocked by: 1

- [ ] 2.1 `acp/turns.test.ts` (`SessionTurns` scripted IO): failing tests for `started-new-turn` while the prompt runs (result `steered`, no inbox entry, no second prompt, one `turn-ended`) and after the prompt returned (result `steered`, one `warning` update, no `turn-started`, no prompt), and that steering stays on after `prompt-required` and `started-new-turn`
- [ ] 2.2 `acp/turns.ts` `#accept` / `#steer`: handle the three outcomes per design D3 and D4

## 3. Profiles and the fake agent on the real wire

Blocked by: 2

- [ ] 3.1 `domain/profiles.test.ts`: expect `pi` steering `ext` and `default` steering `hold`, and `profileFor({command: "codex-acp", args: []})` is `default`; then change `domain/profiles.ts` (design D5) with the recorded reason on `default`
- [ ] 3.2 `testing/fake-acp-agent.ts`: answer `injected` / `promptRequired` + `reason: "noRunningTurn"`, refuse a request without `_meta.steering.idleBehavior: "promptRequired"` with `-32602`, add scenario fields `steeringIdle: "startedNewTurn"` and `steeringReply` (raw answer during a turn) (design D6)
- [ ] 3.3 `acp/turns.test.ts` (fake-agent part): launch steering tests through `command: "pi-acp"`; cover the delta scenarios "Steering agent takes the Input at its next step" (with trace `_meta`), "Steering stays on after an injected answer", "Agent-started turn is not prompted again", "Unknown steering answer holds Inputs", "Steering error answer holds Inputs"; replace "a steering agent on the pi profile is held" with "codex-acp holds Inputs" (`command: "codex-acp"`)
- [ ] 3.4 `acp/contract.test.ts`: run the `AgentSessionPort` contract suite on the `pi` profile (`command: "pi-acp"`) so it exercises steering
- [ ] 3.5 `tests/web/session-pool-acceptance.test.ts` "Input reaches a running session at its next step": seed the pool agent under a `pi-acp`-named command through a new `tests/web/support/sessions.ts` helper `linkAgent` (a symlink to bun, as `acp/test-support.ts` `linkBun` does)

## 4. Recorded pi-acp steering exchange

Blocked by: 1

- [ ] 4.1 Capture from `crates/pi-acp` with fake pi fixture `steer-turn.jsonl`: the `initialize` result `_meta`, a running-turn steer with its `injected` answer, an idle steer with its `promptRequired` answer; write `packages/session-pool/src/testing/fixtures/pi-acp-steering.json` with a `source` provenance field, and add that path to the `rust` paths filter in `.github/workflows/ci.yml`
- [ ] 4.2 `acp/fixtures.test.ts`: "Recorded pi-acp exchange decodes": `agentInfoOf` reports steering, and each answer decodes through `steeringOutcome` to its expected outcome
- [ ] 4.3 `crates/pi-acp/tests/steering.rs`: "Recorded exchange matches pi-acp": read the fixture via `CARGO_MANIFEST_DIR`, send the recorded requests, and assert the `initialize` `_meta` and both answers equal the recorded ones

## 5. Gate

Blocked by: 3, 4

- [ ] 5.1 Run `bun run check` and `cargo test -p pi-acp`; fix failures within the change scope
