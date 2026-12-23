## Design Summary

**Intent.** Risk found after a session started must reach its effort. Today the risk questions `risk:irreversible` and `risk:security` are asked only when a session is created. An effort re-decision gets the derived signal `migration` and nothing else, so a chat message such as "this turned out to touch authentication" cannot put a floor under the effort. Since #184 the re-decision already sees the brief, the timeline and the triggers; this change lets the decider judge risk on them.

**Behaviour.**

- An effort re-decision that asks an entry also asks the two risk questions, with the same text and anchors as creation.
- A risk answer above the rubric threshold (0.7) raises the re-decided effort to at least `high`, exactly as at creation. The risk block of the decision records the answers and the floor.
- The risk questions may use the timeline and the triggers as evidence, and judge the whole work of the session, including what is already done: a risky edit made earlier is still in the diff until it ships.
- **The latest answers decide.** Each re-decision judges risk afresh. A floor set by an earlier answer, at creation or at a re-decision, is not carried over: when the new answers are low and there is no derived signal, the effort may be lowered as today.

**What the user sees.** A `chat` message saying the work touches authentication, in a session with no derived signal, gives `high` or above when the decider is confident. When the user later drops that part, the next re-decision can lower the effort at once.

**Goals**
- Creation and re-decision treat risk the same way: same questions, threshold, floor and record.
- Low risk answers leave the re-decision as it is today.

**Non-goals**
- No new risk question, derived signal, threshold value or stored risk state.
- No change to which sessions and triggers are asked, to batching, or to the timeline bounds.
- No risk question where no entry is called: fix round 5, a single offered level, a subagent or a flagged model.
- No use of risk data by tuning.

**Anti-goals**
- One false alarm must not hold a session at `high` for the rest of its life.
- An entry that gives no risk answer must not make the re-decision fail.

**Existing requirements this change alters**

| Spec | Requirement | Change |
|---|---|---|
| `decider-system-one` | *Request context* | "An effort decision request MUST NOT ask a risk question" is reversed: it asks `effort` and both risk questions. |
| `decider-system-one` | *Session rubric*, *Rubric version*, *Session rubric levels* | Version 5; the version 1 to 4 fingerprints stay pinned and the levels are unchanged. |
| `decider-system-one` | *Risk questions*, *Risk answers* | They cover effort requests, and the instructions name `timeline` and `triggers`. |
| `decider-system-one` | *Risk floor* | A risk answer floors an effort decision too. "Answer floor is not carried to re-decisions" is kept in meaning and restated: the re-decision's own answers decide. |
| `domain-contracts` | *DeciderPort* decisions and answer validity | An effort answer may carry risk probabilities, validated as on a session answer. The issue names only `decider-system-one`; this second spec is needed because the port is the only path for the answers. |

## Alternatives Considered

### Alternative A: Judge risk afresh at every re-decision
- **Approach**: only the latest risk answers and the current derived signals set the floor.
- **Pros**: no stored state and no second threshold; creation and re-decision follow one rule; a dropped risk releases the floor at once. The brief and the timeline still show earlier risk evidence.
- **Cons**: an answer moving around 0.7 can drop the floor and bring it back; an old message can leave the bounded timeline.
- **Outcome**: chosen.

### Alternative B: Keep the floor until risk is clearly low
- **Approach**: an answer floor persists until a later answer falls below a second, lower threshold, for example 0.3.
- **Pros**: less movement around the threshold.
- **Cons**: a second threshold with no data to choose it; the floor depends on earlier records, so a failed read could change the level.
- **Why not chosen**: it adds state and a guessed value for a problem not yet observed. Recorded risk blocks will show whether it is needed.

### Alternative C: Keep the floor for the rest of the session
- **Approach**: once a risk answer floors the effort, the session never goes below `high`.
- **Pros**: the safest against a missed risk.
- **Cons**: one false alarm fixes the cost of the whole session.
- **Why not chosen**: it contradicts the acceptance criterion that low risk answers may lower the effort as today.

## Agreed Approach

Alternative A (owner-approved). The re-decision sees the work and its history, so it can judge risk itself. This keeps one rule for both kinds of decision and leaves a sticky floor as a later step, if the recorded data asks for it.

## Key Decisions

1. The latest risk answers decide; no earlier answer floor persists (owner).
2. The risk questions are shared by creation and re-decision and may use the timeline and triggers, under rubric version 5 (owner). The tuning windows restart, because they count only samples of the current version.
3. Risk is judged on the whole work of the session, not only on what remains (owner). The effort question keeps judging the remaining work.
4. The effort answer in `domain-contracts` gains optional risk probabilities (owner).
5. A missing risk answer is accepted as no probability; an invalid one fails that entry and the next is asked, as at creation.
6. When every entry fails, the current level is kept, as today.

**Accepted limits**
- Tuning measures flip-flops on the recorded level, after the floor. A risk answer moving around the threshold can therefore look like a flip-flop and raise the lowering margin, which does not cure it. The existing revert undoes a margin rise that does not lower the share. Revisit if recorded risk blocks show floors switching on and off within a session; a sticky floor (Alternative B) would then be the candidate.

## Open Questions

None.
