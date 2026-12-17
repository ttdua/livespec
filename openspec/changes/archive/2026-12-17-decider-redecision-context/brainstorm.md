## Design Summary

**Intent.** An effort re-decision (a milestone or a batch of effort triggers) must answer "how much care does the remaining work need?" on the same information as the session's creation, plus what happened since. Before this change the re-decision request carries only its triggers and the risk signals (`session-pool/src/server/effort-ask.ts` builds it with `context: ""`; #160 adds the triggers, #183 the risk signals), and asks effort as a Choice question while creation asks an anchored Score question, so the creation-to-first-milestone gap reported by `decider-tuning` compares two different scales.

**What the decider sees at a re-decision (owner-approved layout, stable to newest):**

1. **The work** (same source as the creation request): `workProfile` (role, *current* phase), `work` (the stored brief, #171), `facts`, `riskSignals` (#183).
2. **What happened since creation:** one `timeline`, oldest first, bounded to the latest 20 events, the creation decision always kept:
   - `decided`: the creation decision (tier, effort) and each later effort decision (level, trigger kinds);
   - `attempt`: unit attempt results (round, green/red);
   - `review`: finished reviews (round, findings count);
   - `input`: Inputs the session received (class, text cut to 500 characters), without the context Input (it repeats the brief) and without the Inputs already in `triggers`.
3. **Why now:** `triggers` (kind, text up to 2000 characters, #160).

Not sent: `currentEffort` (it anchors the answer; the lowering check in code still uses the current level), `targetMix` (as at creation), agent messages (noisy self-report; follow-up).

**One scale.** The re-decision asks the same anchored Score `effort` question as creation, under one rubric. The effort instruction now inspects `timeline` and `triggers` too, and its focus says to judge the care the remaining work needs, letting failures and findings raise it and lowering it only when the timeline shows the work is simpler than judged. #183 already raised the rubric to version 2, so this change raises it to **3** and keeps the fingerprints of 1 and 2. No release exists, so no recorded tuning data is lost in practice.

**Reporting.** Effort records keep the rubric version they were asked under; the creation-to-first-trigger gap of the tuning overview is reported per rubric version, and the raise guard uses pairs of the current version.

**Goals**
- A milestone request of a change main session carries the same brief as its launch request.
- Creation and re-decision effort scores share one scale (same Score question, anchors and version).
- The decider sees cause and effect since creation: the effort chosen and the outcomes it produced.
- The creation/first-milestone gap is reported per rubric version.

**Non-goals**
- No new trigger kinds or batching (#160), no new milestone producers (#181), no change to the risk floor (#183).
- No change to how the level is mapped from the score (cut points, `lowerMargin`).
- No re-decision for subagents or flagged models; no tier re-decision.
- Risk questions on re-decision requests and agent message summaries: follow-up issues.

**Anti-goals**
- The brief, the timeline or Input texts are never stored on a decision record.
- The request must not grow without bound on a long-running main session.
- A failure to gather any part must not block or fail the decision: that part is left out.

**Existing requirements this change alters**
- decider-system-one *Request context*: says that apart from its risk signals the effort request is not changed; it now carries the work, the timeline, no current effort and no target mix, and asks the shared Score question.
- decider-system-one *Session rubric*, *Session rubric levels*, *Rubric version*: version 3 shared with the effort request.
- decider-system-one *Single level questions*: an effort request with one offerable level calls no entry.
- decider-system-one *Recorded decisions and events*: effort records keep the rubric version; a per-session record read.
- session-pool: new requirements for the work context and events of an effort request (the existing *Effort changes at milestones* is not changed).
- decider-tuning *Tuning overview*, *Quality guard on lowering*: gap per rubric version, shares over decisions the list was asked for, raised share over current-version pairs.

**Follow-ups from #160 settled here**
- `mix.ts` shares: the rules-fallback and no-op shares count only effort records with at least one trigger that the decider list was asked for; policy records (fix round 5, single offered level) count in no share.
- `insertDecision` savepoint: not needed; no new caller wraps decisions in an outer transaction.

## Alternatives Considered

### Alternative A: Three separate lists (creation, history, outcomes)
- **Approach**: send the creation decision, earlier decisions and work outcomes as separate fields.
- **Pros**: simple to build and test per source.
- **Cons**: the model must merge them by time to see cause and effect; easy to miss that a raise followed two red attempts.
- **Why not chosen**: the timeline shows the effect of each decision directly.

### Alternative B: Timeline, keep `currentEffort`
- **Approach**: as chosen, plus the current level in the state.
- **Pros**: the model knows where it stands.
- **Cons**: anchors the answer to "keep"; the rubric asks for absolute judgement; stability is already in code (lowering check, risk floor).
- **Why not chosen**: the current level stays visible as evidence in the timeline, not as an anchor.

### Alternative C: Timeline with agent messages
- **Approach**: also send the agent's messages and tool calls from the activity log.
- **Pros**: shows what the agent is struggling with.
- **Cons**: large, noisy, may hold tool output; needs summarisation to be useful.
- **Why not chosen**: out of scope; a follow-up can add a summary event.

## Agreed Approach

One timeline, the work block identical to creation, triggers last, no current effort, rubric version 3 shared by creation and re-decision. The pool sends what it owns (role, current phase, brief, facts, risk signals, Input events, attempt and review events); the decider service adds the `decided` events from its own records and merges and bounds the timeline.

## Key Decisions

- Rubric version 3 (owner decision; #183 took version 2).
- The re-decision effort question is the shared Score question.
- The state holds no `currentEffort` and no `targetMix`.
- Bounds (owner-approved defaults, not validated by data yet, named constants): timeline 20 events, Input text 500 characters, each read 2 seconds.
- The context Input and the batch's own Inputs are left out of the timeline.
- Missing brief → `work: null`; a failed read leaves that part out with a warning; the decision proceeds.

## Open Questions

- None blocking. The bounds are to be revisited once tuning has data.
