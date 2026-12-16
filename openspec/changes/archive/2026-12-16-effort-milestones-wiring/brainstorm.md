## Design Summary

**Intent.** Make effort re-decisions at milestones happen in production. `session-pool` asks the decider list for an effort only when an Input reaches it through `SessionPool.enqueue` with a milestone ("Input delivery through the pool", "Effort changes at milestones"). No producer does that today: `@livespec/changes` and `@livespec/requests` enqueue straight into the Input queue, so no milestone is stored, `decideEffort` is never called, and `decider-tuning` has no first-milestone decisions for its creation-to-milestone gap.

**What changes for the owner and the agents:**

- **Phase.** Every entry into a phase of a running change (`nextPhase`, and `returnToPhase` when the change moves) sends the change's main session the phase entry message of `role-prompts` ("Phase entry message": facts, what the phase asks, outputs, pack notes, pack skills; for a return, the phase returned from and the reason). Today no production code sends a phase entry at all, so this also gives the agent its phase guidance for the first time. That Input carries the milestone `phase`, with an id stable per change, phase and iteration, so a repeated delivery of the same entry never asks twice.
- **Start.** The first phase entered at Start also gets its phase entry message (after the context package), but **without** a milestone: the effort at creation was just decided, and `decider-tuning` already starts segment 0 at creation.
- **Gate.** Answering a gate request (Define, Plan, Ship gate, Shaping review) or requesting changes on it sends the existing `answer` Input with the milestone `gate`, one id per request and round.
- **Answer.** Answering a Stuck request or a scope decision sends the existing `answer` Input with the milestone `answer`, one id per request.
- **Everything else is unchanged.** Questions, amendments, new-dependency requests, discussion messages and the context package carry no milestone; subagent sessions and flagged models never ask (guards of `session-pool` and `decider-system-one`).
- **Content.** The decider sees the milestone's own content through #160's trigger text (the Input text): the phase entry message, or the answer with its choice and notes.

**Goals.** The three closed-list milestones reach the main (or Shaping) session through the pool; one effort request per milestone id; `decider-tuning` receives first-milestone decisions.
**Non-goals.** New trigger kinds or batching (#160); the work brief in the re-decision request (`decider-redecision-context`, #171 follow-up); the MCP tools that call `next_phase` (#40).
**Anti-goals.** Two effort requests for one transition; a milestone on Start; a milestone that blocks or fails the phase move or the answer when the Input cannot be enqueued.

**Existing requirements this change alters (stated explicitly):**

- `change-lifecycle` › *Next phase*, *Return to an earlier phase*: a phase entry now also enqueues the phase entry Input with a `phase` milestone to the main session. *Main session*: Start enqueues the first phase entry after the context package.
- `requests` › *Answering a request*, *Request changes and rounds*, *Inputs reach the asker*: the `answer` Input of a gate, Stuck or scope-decision request carries its milestone and goes through the session pool instead of the Input queue.
- `session-pool` › *Input delivery through the pool*: the sentence "the application code that produces a phase transition, a gate decision or the answer … passes it" becomes a tested scenario rather than an unowned promise. No pool behaviour changes.
- `role-prompts` › *Phase entry message*: its rule "rendered for every entry into a phase" gets its first production caller; the renderer is unchanged.

## Alternatives Considered

### Alternative A: Short phase notice
- **Approach**: the phase milestone rides a one-line notice (`Entered phase build (iteration 2)`); the full phase entry is a later change.
- **Pros**: small; no pack or skill wiring.
- **Cons**: the decider sees almost nothing; the agent still gets no phase guidance.
- **Why not chosen**: owner chose the full phase entry message.

### Alternative B: Session pool subscribes to events
- **Approach**: `session-pool` listens to `change.phase-entered` and `request.answered` and enqueues milestone Inputs itself.
- **Pros**: producers untouched.
- **Cons**: the pool would render prompts and know request kinds and change phases; the answer Input would be sent twice (once by requests, once by the pool) or requests would have to stop sending it; ownership of Input text moves away from its domain.
- **Why not chosen**: breaks the rule that the producer owns its Input and passes the milestone.

### Alternative C: Producers pass the milestone through their own ports (chosen)
- **Approach**: the changes and requests domains decide the milestone (kind and id) with the Input they already plan; their ports carry it; the composition adapters enqueue through `SessionPool.enqueue`.
- **Pros**: the milestone is a domain decision next to the Input; the pool stays generic; adapters stay thin.
- **Cons**: port shapes change in two packages; the changes service needs a way to get the rendered phase entry.

## Agreed Approach

Alternative C, building on #160's API (`EffortTrigger`, `SessionPool.enqueue` with a trigger). Phase entries use the full phase entry message (owner). The change is blocked by #160 and lands after it.

## Key Decisions

1. Phase milestone Input is the full phase entry message (owner).
2. Issue #181 is blocked by #160 and moves to wave 9; it also depends on `role-prompts` #41, `workflow-packs` #61, `skill-library` #62 (owner, applied to the issue).
3. Start sends the first phase entry without a milestone (my call: creation already decided the effort; tuning's segment 0 starts at creation).
4. A return that only raises Stuck (`stuck-raised`, the change does not move) sends no phase entry (my call: no phase was entered).
5. Request changes on a gate is a gate decision and carries `gate`, one id per round (my call).
6. A Shaping review answer carries `gate` to the Shaping session (my call: it is the Shaping gate, and Shaping sessions are eligible).
7. A failed enqueue after commit is logged and does not refuse the phase move or the answer; the Input key stays idempotent so a retry enqueues it once (my call; follows "Main session" and "Inputs reach the asker").

## Open Questions

- None; #160 is merged and this branch is based on it. The artifacts target its `EffortTrigger` API.
