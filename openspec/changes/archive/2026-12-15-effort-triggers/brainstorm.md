## Design Summary

**Intent.** Make clear when a running work session (change main session, Shaping session) asks the decider list to re-decide its effort. Today only a closed list of milestones does (phase transition, gate decision, answer to a stuck report or a scope decision), so a message that changes how hard the work is ("this turned out to be a security fix") never moves the effort.

**Scope reading (owner decision).** The owner reads issue #160 as *deciding the trigger list*, not as a runtime setting. The trigger list stays fixed in the spec; there is no stored setting, no read or write API and nothing for `ui-settings-pools` (#58) to consume. The issue's in-scope items "domain setting", "read of the setting for the UI and a validated write" and "a trigger kind outside the allowed set is rejected on write" are dropped; the open question on the scope of the setting (global, project, change) no longer applies.

**What changes for the owner and the agents:**

- **New triggers.** Besides the milestones, these Inputs to a main or Shaping session trigger a re-decision: a user chat message, an orchestrator instruction, a CI-failure signal, and a review-comment signal. A CI-success signal, a dependency-merged signal and a `notice` never trigger.
- **Batched per step.** Triggers that arrive while the agent works are gathered and decided in **one** effort request at the step boundary, so the decider sees all of them together. The new level applies from the following step.
- **The decider sees the triggers.** The effort request carries the content of the batched triggers (kind, id, text), and a milestone request carries its own content. Today the request context is empty.
- **No hold for new triggers.** A new trigger's Input is delivered to the agent at the next step as today; only its effort decision waits for the step boundary. Milestones keep today's flow (held until no turn runs, decided, then delivered).
- **Lowering is allowed.** A trigger decision may lower the effort, under the existing cut points and `lowerMargin`, as a milestone decision does. Content such as "only a typo fix" is a valid reason to lower.
- **No effort override in chat.** A message such as "use xhigh" is ordinary trigger content for the decider; the explicit user effort on a change, unit or launch (already decided) stays the only override.
- **Guards unchanged.** Main and Shaping sessions only; models flagged `effort-change-breaks-cache` never change; fix-loop round 5 is `max`; one decision per trigger id; no rules fallback on failure; no-op recorded. Each decision records every trigger kind and id it covered.

**Goals.** New effort-relevant information reaches the decider; the decider gets enough context to choose; no extra delay for chat.
**Non-goals.** A runtime trigger setting or settings screen; effort delivery to the agent (`session-pool` #42, pi-acp #37/#157); tuning (#148); effort at creation (#149); the work brief (#171).
**Anti-goals.** Holding a user chat message until a long turn ends; effort flipping several times inside one step; parsing free-text effort commands.

**Existing requirements altered (stated explicitly):**

- `decider-system-one` › *Effort re-decision policy*: the "closed list" of milestones grows by the four trigger kinds above; scenario *Chat message never asks* is replaced (a chat message now asks, batched); dedupe "one call per milestone id" becomes "one decision per trigger id, one call per batch".
- `decider-system-one` › *Recorded decisions and events*: an effort decision records all trigger kinds and ids of its batch, not one milestone kind.
- `session-pool` › the milestone effort requirement ("Every other Input … MUST NOT cause an effort request or change"): new trigger kinds cause a batched request at the step boundary without holding the Input.
- `decider-tuning` › "the closed milestone list" and "effort decisions of milestones" wording: trigger decisions count as effort decisions; the tuning rules themselves do not change.

**Left to the builder (design.md):** how a trigger kind is attached to an Input at enqueue (Inputs carry only a class, no source and no signal sub-kind), the batch boundary mechanics, the record and store shape for several trigger ids, and the request context format.

## Alternatives Considered

### Alternative A: Runtime trigger setting (issue text as written)
- **Approach**: the trigger kinds become stored, owner-editable data with a validated write and a read for the UI.
- **Pros**: changeable without a spec change; feeds #58.
- **Cons**: store, API and validation for a list that the owner wants to decide once.
- **Why not chosen**: the owner wants the rule clarified, not a setting.

### Alternative B: Hold new triggers like milestones
- **Approach**: a chat or signal Input waits until no turn runs, is decided, then delivered.
- **Pros**: the agent reads the message at the new effort.
- **Cons**: a user chat can wait a whole long turn.
- **Why not chosen**: breaks the non-blocking chat; effort already applies "from the next step".

### Alternative C: One call per trigger, or one in-flight call plus one batched follow-up
- **Approach**: decide each trigger as it arrives (today's dedupe only), or at most one running call with a second gathering the rest.
- **Pros**: effort reacts sooner.
- **Cons**: several calls and level flips per turn; each call sees only part of the information.
- **Why not chosen**: the owner prefers one decision per step with full context.

### Alternative D: Only rewrite `decider-system-one`
- **Approach**: change the policy and records only; leave `session-pool` as is.
- **Pros**: stays inside the capability named in the issue.
- **Cons**: nothing batches at the step boundary or asks for the new triggers, so no effort changes in practice.
- **Why not chosen**: only `session-pool` knows step boundaries.

## Agreed Approach

Fixed trigger list in the spec (no setting), batched once per step with the trigger contents sent to the decider, lowering allowed under `lowerMargin`, no chat override. The rule lives in `decider-system-one` (which kinds trigger, one decision per batch, dedupe per trigger id, records); the batching at the step boundary lives in `session-pool`, which exposes a way to enqueue an Input with its trigger kind. Wiring each producer (chat routing, CI, review, orchestrator) to pass the trigger kind belongs to those producers' own changes.

## Key Decisions

1. No runtime setting: the trigger list is fixed in the spec (owner).
2. New triggers: user chat, orchestrator instruction, CI-failure signal, review-comment signal; not CI success, dependency merged, `notice` (owner).
3. Batch all triggers of a step into one request at the step boundary, for full context (owner).
4. The request carries the content of the batched triggers; the whole-work brief stays with #171, reuse is a follow-up (owner; noted on #171).
5. Trigger decisions may lower the effort under the existing `lowerMargin` (owner).
6. No effort override parsed from chat (owner).
7. Rule in `decider-system-one`, batching in `session-pool`; producers wire the trigger kind in their own changes (owner, approach A).
8. New triggers are not held; milestones keep today's hold (my call, accepted with approach A).
9. A milestone arriving with pending triggers absorbs them into its own decision (my call).
10. Trigger decisions count as effort decisions in `decider-tuning`; only wording changes there (my call).

## Open Questions

- None for the owner. Follow-up after #171: reuse the work brief in the re-decision request.
