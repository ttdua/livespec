## Design Summary

pi-acp lets the livespec host steer a running pi turn through the pre-standard ACP extension `_session/steering`, so an Input reaches a running pi session at its next step instead of waiting for the turn to end (`20-agents.md` › Input while an agent is running; GitHub issue #157).

The business rules stay in livespec and follow dsh-superagent:

- Inputs are an append-only log, idempotent by id, delivered in order, one at a time.
- An Input is read once it is taken into the agent's history.
- An Input that was handed over but never read is queued again, never lost and never duplicated.
- A correction is a new Input; a steered Input is never edited or withdrawn.

Every agent runtime (pi through pi-acp, claude-agent-acp, codex-acp, opencode) serves these rules through the same ACP contract only. pi-acp gets no private path. Its part of the contract:

| # | The host needs | pi-acp provides |
|---|---|---|
| C1 | to know the agent can steer | `initialize` result `_meta.steering = {supported: true}` |
| C2 | to steer while a turn runs, and to keep waking an idle session in its own hands | `_session/steering` forwards the text to pi's `steer` and answers `{outcome: "injected"}` at once; when idle it answers `{outcome: "promptRequired", reason: "noRunningTurn"}`, and pi receives nothing |
| C3 | to know when an Input was read | a `user_message_chunk` session update with the steered text when pi takes it into the turn's context, before the prompt response |
| C4 | never to leave a handed-over Input inside the agent unread | when the turn settles, any steer pi still holds is dropped, with no `user_message_chunk`; the host saw no read and queues the Input again |
| C5 | clear errors | unknown session `-32602`; closed session: the same error as `session/prompt` on a closed session |

The wire shape matches claude-agent-acp v0.117.1, codex-acp (`docs/steering.md`) and opencode v2.5.1, confirmed against their sources:

- request `{sessionId, prompt: ContentBlock[], _meta?: {steering?: {idleBehavior?: "promptRequired"}}}`;
- `idleBehavior` other than `"promptRequired"` is `-32602`, as in claude-agent-acp and codex-acp;
- pi-acp never answers `startedNewTurn`: it behaves as opencode does, and as claude and codex do with the opt-in.

Requirements this changes in `openspec/specs/pi-acp/spec.md`:

- **Initialize and pi discovery**: the `initialize` response gains `_meta.steering`.
- **Turn streaming**: a turn also streams `user_message_chunk` for steered messages. The scenario "Prompt while a turn runs" (`-32003`) stays unchanged.
- **Session close**: a `_session/steering` request for a closed session fails like `session/prompt` does.
- New requirement for `_session/steering` itself.

## Alternatives Considered

### Alternative A: Recover the race inside pi-acp
- **Approach**: at `agent_settled`, take the steers pi still holds and send them again as a `prompt` within the same ACP turn.
- **Pros**: the `injected` answer always ends in a read in the same turn.
- **Cons**: the adapter decides to start model work the host did not ask for. That breaks "the host owns delivery and waking". No other adapter does this.
- **Why not chosen**: the host already re-queues unread Inputs (dsh rule); C3 + C4 give it what it needs without a private behaviour.

### Alternative B: Editable steers for pi only
- **Approach**: give each steer an id. A pi-only method replaces the pending steer list (`clear_queue` then `steer` again) and reports which steers were taken.
- **Pros**: the user can edit, delete or merge a message until pi reads it.
- **Cons**: no other ACP agent can do this, so session-pool would need a pi-only branch. It also contradicts the append-only Input log of dsh-superagent.
- **Why not chosen**: business logic comes first, and it is the same for every agent runtime.

### Alternative C: Accept the end-of-turn race
- **Approach**: scope of the issue only, with no read signal and no cleanup. A steer that arrives after pi's last queue check stays in pi's queue for the next run.
- **Pros**: the smallest change.
- **Cons**: the host marks the Input delivered, while pi takes it in silently at some later run, or never if no prompt follows.
- **Why not chosen**: it breaks "never lost, never duplicated, read is observable".

## Agreed Approach

Contract C1 to C5 above, from the dsh-superagent business rules and the shared ACP contract. The alternatives each break one of those two constraints; C1 to C5 keep both.

## Key Decisions

- **Business owner**: livespec (`inputs`, `session-pool`) owns ordering, idempotency, waking, reading and re-queueing. pi-acp only reports facts and never starts a turn on its own.
- **No editing**: there is no editing, deleting or merging of a steered Input in any adapter. A correction is a new Input.
- **Idle answer**: when idle, pi-acp always answers `promptRequired`, whether or not the request carries `idleBehavior`. The client then sends `session/prompt`.
- **Read signal**: the read signal is the standard `user_message_chunk` update, not a pi-only `_meta`. A host that does not see it falls back to its current rule.
- **Steering mode**: pi's steering mode stays `one-at-a-time`. `set_steering_mode` writes pi's global user settings, so pi-acp never sends it. Several steers in one turn reach pi one per step; this is a known limit.
- **Scope unchanged elsewhere**: `session/prompt` during a turn keeps answering `-32003`. ACP v2 and the client side stay out of scope.
- **Issue updated**: #157 now lists C3, C4, the `idleBehavior` validation and the steering-mode limit.
- **Effort triggers**: which Inputs re-decide a session's effort is a separate change, #160 `effort-triggers`.

## Open Questions

- Follow-up outside this change: the `inputs` requirement "Read from session updates" marks every delivered Input read when a turn completes, and never hands a delivered Input to the same session again. With C3 and C4, `session-pool` and `inputs` should use `user_message_chunk` as the read signal for steered Inputs, and queue again a delivered Input that the turn cleared without reading. That is a change to `inputs` and `session-pool` (#42), not to pi-acp. To be raised as its own issue.
