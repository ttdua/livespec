## Design Summary

pi-acp lets the livespec host steer a running pi turn through the pre-standard ACP extension `_session/steering`, so an Input reaches a running pi session at its next step instead of waiting for the turn to end (`20-agents.md` › Input while an agent is running; GitHub issue #157).

The business rules stay in livespec and follow dsh-superagent:
- Inputs are an append-only log, idempotent by id, delivered in order;
- a correction is a new Input, and a steered Input is never edited or withdrawn.

livespec must be able to run other ACP coding agents (opencode, claude-agent-acp, codex-acp, and later ones), so every agent runtime serves these rules through **one shared contract**. pi-acp adds nothing that the host would have to rely on beyond that contract.

pi-acp's part of the contract:

| # | The host needs | pi-acp provides |
|---|---|---|
| C1 | to know the agent can steer | the `initialize` result carries `_meta.steering = {supported: true}` |
| C2 | to steer while a turn runs, and to wake an idle session itself | `_session/steering` forwards the text to pi's `steer` and answers `{outcome: "injected"}` at once. When idle it answers `{outcome: "promptRequired", reason: "noRunningTurn"}` and pi receives nothing |
| C3 | an `injected` steer is never lost | the adapter never drops a steer it answered `injected`. pi takes it at its next step; if the turn settles first, pi takes it at the start of its next run (it stays in pi's queue, as in opencode's inbox) |
| C5 | clear errors | unknown session `-32602`; closed session: the same error as `session/prompt` on a closed session |

How the host counts a steered Input as read stays the shared ACP v1 rule: read when the turn completes after delivery (living spec `inputs` › Read from session updates; `session-pool` › Input delivery through the pool). pi-acp reports no read signal of its own.

The wire shape matches claude-agent-acp v0.117.1, codex-acp (`docs/steering.md`) and opencode v2.5.1, confirmed against their sources:
- request `{sessionId, prompt: ContentBlock[], _meta?: {steering?: {idleBehavior?: "promptRequired"}}}`;
- an `idleBehavior` other than `"promptRequired"` is `-32602`;
- pi-acp never answers `startedNewTurn`: it behaves as opencode does, and as claude and codex do with the opt-in.

The meaning of `injected` was also checked against the same sources (2026-12-13):
- **claude-agent-acp** holds the turn until the steered work ran (`Turn.steeredEchoes`).
- **opencode** keeps the steer in its inbox for the next run (`resume: false`).
- **codex-acp v1** drops a steer silently when the turn completes before Codex records it. That is an outlier, which the host handles in the agent's profile, not a model for pi-acp.

Requirements this changes in `openspec/specs/pi-acp/spec.md`:
- **Initialize and pi discovery**: the result gains `_meta.steering`.
- **New requirement** for `_session/steering`, and one for its errors.
- **Turn streaming** is unchanged: the scenario "Prompt while a turn runs" (`-32003`) stays.

## Alternatives Considered

### Alternative A: Read signal and end-of-turn cleanup (iteration 1, withdrawn)
- **Approach**:
  - send a `user_message_chunk` when pi takes a steered message;
  - at the end of a turn, clear the steers pi did not take (`clear_queue`), so the host re-sends them.
- **Pros**: an exact read state for pi.
- **Cons**:
  - No other ACP v1 adapter reports a steered message as read. A host that relies on it needs a pi-only branch.
  - A clearing adapter makes `injected` revocable, which is the opposite of claude and opencode.
  - With the living `inputs` read rule, a cleared steer would be lost.
  - Plain clients may also show the message twice: claude-agent-acp deliberately drops its echo.
- **Why not chosen**: it breaks the shared contract that lets livespec add other ACP agents. Implemented in iteration 1, then removed in iteration 2.

### Alternative B: Recover the race inside pi-acp
- **Approach**: at `agent_settled`, take the steers pi still holds and send them again as a `prompt` within the same ACP turn.
- **Pros**: the steer is read in the same turn.
- **Cons**: the adapter starts model work the host did not ask for, and no other adapter does this.
- **Why not chosen**: pi already takes a queued steer at the start of its next run, and the host owns waking.

### Alternative C: Editable steers for pi only
- **Approach**: give each steer an id; a pi-only method replaces the pending list.
- **Pros**: the user could edit a message until pi reads it.
- **Cons**: no other ACP agent can do it, and it contradicts the append-only Input log.
- **Why not chosen**: business logic comes first, and it is the same for every agent runtime.

## Agreed Approach

C1, C2, C3 and C5 above. pi-acp serves exactly the shared contract, both its wire shape and its meaning, and nothing the host must rely on beyond it. Each alternative breaks either the shared contract or the dsh rules.

## Key Decisions

- **Business owner**: livespec (`inputs`, `session-pool`) owns ordering, idempotency, waking, reading and re-queueing. pi-acp only forwards, and never starts a turn on its own.
- **Extensibility rule**: a behaviour added to pi-acp, or to any adapter livespec ships, must be checked against at least two reference adapters and the ACP standard or proposal, for both wire shape and meaning. A behaviour only one runtime has may be an optional optimisation, never something correctness depends on. Recorded in `20-agents.md` › Agent runtime contract.
- **Read rule**: pi-acp sends no `user_message_chunk` for steered messages and clears nothing at the end of a turn.
- **Idle answer**: when idle, pi-acp always answers `promptRequired`, whether or not the request carries `idleBehavior`.
- **Steering mode**: pi's steering mode stays `one-at-a-time`. `set_steering_mode` writes pi's global user settings, so pi-acp never sends it.
- **Scope unchanged elsewhere**:
  - `session/prompt` during a turn keeps answering `-32003`;
  - ACP v2 and the client side stay out of scope;
  - #157 drops the read signal and the cleanup.
- **Effort triggers**: which Inputs re-decide a session's effort is a separate change, #160 `effort-triggers`.

## Open Questions

- Outside this change: the merged `session-pool` (#161) decodes steering answers as `steered` / `prompt-required` and sends no `idleBehavior` opt-in, while every real adapter, pi-acp included, answers `injected` / `promptRequired`. Its `pi` profile still says `steering: "hold"`. Tracked as #162 `session-pool-steering-wire`; #42 stays closed.
