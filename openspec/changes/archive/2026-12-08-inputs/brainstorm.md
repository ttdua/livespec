## Design Summary

`inputs` (issue ttdua/livespec#26, module `workflow-core`, wave 5) is the per-session Input queue behind decision D18: nothing that arrives while an agent works stops it; it becomes a stored Input that the session takes at its next step, or that wakes it when idle. Scope, out of scope and acceptance criteria are settled by the issue; it lists no open questions, so this brainstorm confirms the design from `01-workflow.md` §9 and `20-agents.md` › *Input while an agent is running* and fixes the boundary with the changes that build on it (`session-pool` #42, `orchestrator` #44).

What the change delivers:

- **Input**: an item addressed to one agent session, of class `answer`, `instruction`, `signal` or `notice`, with text, the project it belongs to and a caller-supplied idempotency key. Enqueueing the same key again returns the stored Input and adds nothing.
- **Per-session order**: a session takes its Inputs in the order they were queued.
- **States**: `queued` → `delivered` → `read`, then `acknowledged` for instructions only. Every transition is recorded with its time, so the change timeline (a later UI change) can show it.
- **Delivery contract**:
  - a running session gets every queued Input steered at its next step, in order;
  - an idle session is woken when at least one queued Input is not a `notice`; the whole queue, notices included, is then delivered in order;
  - an idle session whose queue holds only notices is not woken; the notices wait for the next turn.
- **Read** is recorded when the agent actually takes the Input: when the turn it starts begins, or when the turn it was steered into completes. An interrupted or failed turn leaves steered Inputs delivered but unread.
- **Replacement session**: when a session is replaced (restart that needs a new session, a fresh session in the fix loop), every unread Input (queued, or delivered but not read) moves to the replacement and is delivered there once, in its original order.
- **Never twice**: an Input is delivered to a given session at most once, and never again once read.
- **Routing records** for chat messages: the orchestrator's decision (`reply`, `command`, `attach`, `shape`), its reason, the quoted evidence from the message, the target (change for `attach`, Input created for it), and every redirect the user made, in order.

Boundary with other changes (my calls, from the issue and the breakdown):

- `inputs` owns the queue, the states, the delivery rules, the read/ack recording and the delivery step that calls `AgentSessionPort.deliver`. It is proved against the `ScriptedAgentSession` fake from `domain-contracts`.
- `session-pool` owns the ACP adapter, slots and when to wake: it asks `inputs` whether a session needs waking, reserves a slot, then asks `inputs` to deliver. It also decides when a session is replaced and tells `inputs`.
- `orchestrator` writes routing records and enqueues the `instruction` for `attach`; `change-lifecycle`, Verify, forge and settings changes enqueue the other classes. Who produces which Input is theirs.
- Inputs for a change that has no session yet (not started) and stopping subagents when a change goes back are out of scope here (orchestrator / change-lifecycle).

The composition root binds the new service and runs its migrations, which adds `inputs` to the existing `composition-root` requirement *Composition root* (it lists the bound services and the migrations run). No `domain-contracts` requirement changes: the existing `input.queued` event, `InputId`/`SessionId` ids and `AgentSessionPort` are reused as specified.

## Alternatives Considered

### Alternative A: Queue only, delivery entirely in session-pool
- **Approach**: `inputs` stores Inputs and states; `session-pool` decides what to deliver and when, and records delivered/read.
- **Pros**: smallest change now; one place for all session behaviour.
- **Cons**: the issue's acceptance criteria (never delivered twice, unread reach the replacement, notice does not wake) could not be proved in this change; the delivery rules would live far from the data they guard.
- **Why not chosen**: the issue puts the delivery contract and those criteria in this change.

### Alternative B: Inputs as outbox effects
- **Approach**: each Input is a `store_effects` row; the effect dispatcher delivers it.
- **Pros**: reuses retries, backoff and idempotency keys from `sqlite-store`.
- **Cons**: effects are global and retried on a timer, not ordered per session; they have no `delivered`/`read`/`acknowledged` states, no notice-holding and no transfer to a replacement session.
- **Why not chosen**: the Input lifecycle does not fit the effect lifecycle.

### Alternative C: Own queue with delivery rules, slots left to session-pool (chosen)
- **Approach**: `inputs` stores Inputs in its own tables, decides what a session may receive given its state, delivers through `AgentSessionPort` and records the results; `session-pool` supplies slots and replacement.
- **Pros**: acceptance criteria are provable now with the fake; one owner for Input state; `session-pool` stays about processes and capacity.
- **Cons**: two changes touch delivery, so the seam must be explicit.
- **Why not chosen**: chosen.

## Agreed Approach

Alternative C. It matches the design references (stored Inputs, ordered per session, steer at the next step, idempotent, delivered/read tracking, classes) and the split in `03-change-breakdown.md` (`inputs`: queue, classes, order, delivered/read, idempotency, routing records; `session-pool`: ACP, slots, delivery by steer). The seam is two questions `session-pool` asks (does this session need waking; deliver what it may take now) and one thing it tells (this session is replaced by that one).

## Key Decisions

- Four classes and their delivery as in `20-agents.md`; `answer`, `instruction` and `signal` wake an idle session, `notice` never does.
- When an idle session is woken, queued notices ahead of the waking Input are delivered with it in order, so order is never broken to honour "notice does not wake".
- Read is recorded from what the agent reports (turn start, or completion of the turn an Input was steered into); delivered-but-unread Inputs are not re-sent to the same session.
- Acknowledgement applies to instructions only and implies read.
- Unread Inputs move to the replacement session with their original order and are delivered there once.
- Idempotency keys are supplied by the producer; a repeated key is not an error and returns the first Input.
- Routing records keep the full redirect history; the latest decision is the current one.
- No new id kinds or event types in `domain-contracts`; chat message ids are plain strings owned by the orchestrator's conversation.
- Out of scope: Inputs for a change not started yet, stopping subagents on go-back, the timeline UI, the ACP adapter, slots, who produces each Input.

## Open Questions

None. The issue settles scope and acceptance criteria; the boundary calls above are recorded as assumptions for review.
