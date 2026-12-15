## Why

Steering never works against a real ACP adapter. The pool decodes `steered` / `prompt-required`, which no adapter sends, and sends no `idleBehavior` opt-in. The first real answer is a decode error, the session holds every Input to the turn boundary for the rest of its life, and Inputs never reach a running agent at its next step. pi-acp now steers (#157), so the pool can speak the real wire and steer pi, opencode and claude sessions. Agents whose steering is lossy or unverified (codex-acp on v1) must keep holding.

## What Changes

**Steering answers**
- From: `_session/steering` answers decode as `steered` or `prompt-required`; anything else turns steering off for the session.
- To: `injected` means `steered`. `promptRequired` (with its `reason`) starts or continues a turn with the Input through `session/prompt`. `startedNewTurn` counts the Input as delivered, with no second `session/prompt`. Any other answer stays a protocol error and keeps the existing fallback (hold for the rest of the session).
- Reason: these are the answers pi-acp, opencode, claude-agent-acp and codex-acp send.
- Impact: non-breaking inside `@livespec/session-pool`; the `AgentSessionPort` results stay `started` / `steered`.

**Steering opt-in**
- From: `_session/steering` carries only the trace `_meta`.
- To: every `_session/steering` request also carries `_meta.steering.idleBehavior: "promptRequired"`, so the pool keeps waking an idle session itself.
- Reason: without it, claude-agent-acp and codex-acp start a turn on their own for an idle steer.
- Impact: non-breaking.

**Profiles**
- From: `pi` steering `hold`; `default` steering `ext`.
- To: `pi` steering `ext`; `default` steering `hold`. An agent without its own profile, codex-acp included until #176, holds Inputs to the turn boundary.
- Reason: pi-acp steers since #157. Unverified agents must not steer (P5). codex-acp v1 drops late steers (`trackSteerLanding`). The codex profile itself is deferred to #176.
- Impact: agents on `default` lose steering. They keep turn-boundary delivery, so no Input is lost.

**Test wire**
- The fake ACP agent answers with the real wire and checks the opt-in.
- A pi-acp steering exchange recorded from `crates/pi-acp` is decoded in a contract test.
- A pi-acp test checks that the adapter still sends the recorded answers, so a wire drift on either side fails CI.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `session-pool`: three requirements change.
  - *Turns and steering*: the steering wire values, the `idleBehavior` opt-in, the `startedNewTurn` answer, and the recorded pi-acp exchange.
  - *Agent profile contents*: `pi` steering becomes `ext` and `default` becomes `hold`.
  - *Input delivery through the pool*: its steering scenario names the `pi` profile, since `default` now holds.

## Impact

- Code in `packages/session-pool/src`:
  - `acp/v1/decode.ts`, `acp/v1/connection.ts`, `acp/protocol.ts`, `acp/turns.ts`;
  - `domain/profiles.ts`;
  - `testing/fake-acp-agent.ts`;
  - a new `testing/fixtures/pi-acp-steering.json`.
- Tests:
  - `acp/v1/connection.test.ts`, `acp/turns.test.ts`, `acp/contract.test.ts`, `acp/fixtures.test.ts`, `domain/profiles.test.ts`;
  - `tests/web/session-pool-acceptance.test.ts`.
  - Fake-agent tests that expect steering must launch through a steering profile, because the fake runs as `bun`, which selects `default`.
- `crates/pi-acp/tests/steering.rs`: a test-only check against the recorded exchange. pi-acp behaviour is unchanged.
- No dependency, schema or public API change.
