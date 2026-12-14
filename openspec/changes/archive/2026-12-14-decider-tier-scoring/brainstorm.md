## Design Summary

**Intent.** Put the tier mix of session launches under stored, tunable cut points, and let Jev decide every part of a session launch that it can: the tier (through its probabilities and the cut points), the model inside that tier, and the effort (through its probabilities and the shared effort cut points). Rules stay the fallback; they never patch part of a valid Jev answer. Any move to a lower tier is opt-in per project and always visible, never silent.

**Flow of a session decision with a decider entry**

```
request -> entry:  tier   question: basic, broad, deep (+ frontier only when the project allows it)
                   model  question: every eligible candidate, with probabilities
                   effort question: low ... xhigh, with probabilities
   |
   v
tier score = Σ rank(tier) × P̂(tier) over the offered tiers only (basic 0 … frontier 3)
   |   frontier off: not asked, not part of P̂, frontierMin unreachable
   v
stored cut points of the project mode (basicMax, broadMax, frontierMin) -> tier T
   |   at basicMax / broadMax the score goes to the lower tier; at frontierMin it is frontier
   v
model = the candidate of tier T with the highest model probability
   |   a candidate outside T is never used, whatever its probability; equal probabilities -> first given
   |   T has no candidate:
   |     allowTierDown off -> the rules decide (rules fallback, see below)
   |     allowTierDown on  -> nearest LOWER tier with a candidate, highest probability there;
   |                          recorded and published as a tier move; never upward, never to frontier
   v
effort = effort score + the stored effort cut points shared with the re-decision,
         without the lowering margin (no current level at creation)
```

**Answer completeness (rules never fill in part of an answer).** An answer is used whole or rejected whole; a rejected answer means the next entry is asked, and rules run only when every entry failed.

| Answer received | Handling |
|---|---|
| `tier`, `model` and `effort`, all with probabilities | The flow above. |
| No `tier`, a `model` and an `effort` (an older System One compatible decider) | The model is used as is when it was offered, rule `answered-model`; otherwise the answer is invalid. |
| `tier` with probabilities, `model` without probabilities | The answered model is used when it is in tier T; otherwise the answer is invalid. |
| `effort` without probabilities | The answered effort is used as is (as the re-decision does today). |
| Missing `model` or `effort`, or any choice or probability not offered | Invalid answer, next entry. |

**Project setting `allowTierDown`** (boolean, default `false`). Both the decider path and the rules path follow it:

| | `allowTierDown` off (default) | `allowTierDown` on |
|---|---|---|
| Jev path, tier T has no candidate | rules decide | nearest lower tier with a candidate |
| Rules path, tier T has no usable candidate | best candidate of T below the fit threshold (`below-threshold`); none in T at all -> `no-candidate`, the session stays pending | nearest lower tier (fit threshold first, then without it); no upward move |

A tier move is never silent: the decision records the requested tier, the tier used and the rule `tier-down`, the `decider.decided` event carries both tiers, and a warning is logged. A `no-candidate` result is recorded with the tier, score and cut points.

**Record for tuning.** Each session decision record holds the tier probabilities, the tier score, the tier cut points used, the requested and used tier, the model probabilities, the chosen model, the effort probabilities, effort score and effort cut points, the rule, and the entry that answered.

**Goals**
- No threshold in the decision logic: changing a stored cut point changes the tier.
- One set of effort parameters for creation and re-decision.
- `decideSession` keeps returning `model` and `effort` to its caller.

**Non-goals** (from the issue): tuning the cut points (`decider-tuning`), the reviewer independence setting itself (#150, honoured when present, no restriction by default), System One question texts and rubrics, settings screens.

**Anti-goals**
- A rule silently replacing or narrowing part of a valid Jev answer.
- A silent move to another tier; any move to a higher tier.
- Frontier influencing the score when the project does not allow it.

## Alternatives Considered

### Alternative A: One request, model chosen by probability inside the tier (chosen)
- **Approach**: Ask `tier`, `model` and `effort` in one request; the model is the highest-probability candidate inside the tier from the cut points.
- **Pros**: One call per entry; Jev decides the model; the existing System One choice answer already carries a probability per option.
- **Cons**: Jev's model probabilities are given over all candidates, not conditioned on the tier.
- **Why chosen**: Cheapest call pattern that keeps the model a Jev decision.

### Alternative B: Two requests (tier and effort first, then the model inside the tier)
- **Approach**: A second request offers only the candidates of tier T.
- **Pros**: The model choice is conditioned on the tier.
- **Cons**: Two calls per launch (latency and cost), and a second failure path to define.
- **Why not chosen**: Doubles the cost for a small gain in conditioning.

### Alternative C: Code picks the model inside the tier with `chooseModel` (the issue's original scope)
- **Approach**: Jev decides tier and effort; the rules' `chooseModel` picks the model by fit and cost.
- **Pros**: Reuses existing code; deterministic.
- **Cons**: A rule runs after a valid answer and decides something Jev can decide.
- **Why not chosen**: The owner ruled that rules must not take over a decision Jev can make.

## Agreed Approach

Alternative A, with the `allowTierDown` project setting (default off) governing both the decider and the rules path, downward moves only, every move recorded and published.

## Key Decisions

- **Scope change against issue #149 (owner decision):** the in-scope item "Model inside the tier chosen by the existing `chooseModel`" and the acceptance criterion "the model is the one `chooseModel` returns for that tier" are replaced: Jev's model probabilities choose the model inside the tier. `chooseModel` runs only in the rules fallback.
- **Q1 contract shape:** extend, no new decision kind. The port answer carries the tier, model and effort answers with their probabilities; `decideSession` still returns `model` and `effort`, plus `tier`, `score` and `rule`.
- **Q2 tier with no candidate:** with `allowTierDown` off the rules decide; with it on the nearest lower tier is used; no upward move, no move to frontier; never silent.
- **Q3 effort cut points:** one shared set for creation and re-decision; no lowering margin at creation.
- **Q4 mix targets:** `MODE_TARGETS` stay as they are, sent as context; target choice for tuning belongs to `decider-tuning`.
- **Offered tiers:** always `basic`, `broad` and `deep`; `frontier` only when the project allows it, and then it is part of the score.
- **Frontier switch off:** frontier is not asked, not part of the score, `frontierMin` unreachable.
- **Specified requirements altered:**
  - `decider-system-one` › *Request context*: the session request asks tier, model and effort questions.
  - `decider-system-one` › *Effort level from cut points*: it now applies at session creation too (without the margin), not only to kind `effort`.
  - `decider-system-one` › *Recorded decisions and events*: session records keep the tier and model data; the event carries the tier move.
  - `decider-rules` › *Model choice by rules*: tier moves only downward and only when `allowTierDown` is on (the scenario "Tier moves up when nothing below fits" becomes `no-candidate`). Fix round four keeps its own higher-tier offer.
  - `project-settings` › *Project settings defaults*: new setting `allowTierDown`, default `false` (public API change, approved by the owner).
  - `domain-contracts`: the session answer shape (public).
- **`session-pool`:** a small change to pass `allowTierDown` from the project settings; the shape it reads from `decideSession` is unchanged.

## Open Questions

- Peer load sharing inside a tier (least busy, least recently used) is not done; equal probabilities fall back to the given order. Left for a later change.
- The settings screen for `allowTierDown` belongs to `ui-settings-pools` (#58); until then the default applies.
