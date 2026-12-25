## Design Summary

Issue #368 (with #363 merged into it). When the pool has no eligible model in the tier a session needs, the work should go on with the nearest other tier instead of stopping. When no model can take a launch at all, the launch waits without asking the decider again and starts by itself once a model can take it.

**Today**

- A tier without an eligible model stops the work: a unit's build halts, a review or verification is cancelled, and a scout, main or Shaping session waits. In mode `standard` the rules ask `basic` for low units, scouts and verifiers, so a pool without `basic` models stops all three.
- `allowTierDown` (default off) is the only way out, and it never goes up.
- Enabling a model does not retry a waiting launch.
- A launch that gets `no-candidate` asks the decider again at every scheduler run.

**After this change**

1. The project setting `emptyTier` is `up` (default) or `down`. It replaces `allowTierDown`.

   | Needed tier, models in the pool | `up` | `down` |
   |---|---|---|
   | `basic`; only `broad` and `deep` | `broad` | `broad` (nothing below) |
   | `broad`; only `basic` and `deep` | `deep` | `basic` |
   | `deep`; only `basic` and `broad` | `broad` (nothing above) | `broad` |

   The setting names the direction tried first. When that direction has no model, the other one is used, so one missing tier never stops the work. A move never goes to `frontier`.
2. A tier is empty only when it has no eligible model, busy ones included. A busy model is waited for, never replaced because it is busy.
3. Every move is recorded with the needed tier, the used tier and the rule `tier-up` or `tier-down`.
4. A waiting launch is tried again when the worker models, the agents, the settings or the tier cut points change, with no other event.
5. A waiting launch that got `no-candidate` asks the decider again only when its candidates or settings changed.
6. Before a waiting launch uses a model chosen earlier, that model must still be eligible; otherwise the launch is decided again. This holds for pinned and decided models.

**What still cannot run:** a session for which no model is eligible at all, or whose only eligible models are `frontier` while a lower tier is needed. Builds and reviews then end with `no-model` and the main agent is told, as today; other sessions wait and start by themselves under point 4.

## Alternatives Considered

### Alternative A: One setting with a preferred direction
- **Approach**: `emptyTier: up | down`, default `up`; the other direction is used when the preferred one has no model.
- **Pros**: one missing tier never stops the work; the owner chooses between cost and quality; no contradictory combination.
- **Cons**: `up` can cost more; a `deep` task can run on `broad` when nothing higher exists.

### Alternative B: Strictly one direction
- **Approach**: the same setting, without the other direction.
- **Pros**: `up` never lowers the quality and `down` never raises the cost.
- **Cons**: work still stops at the end of the scale, for example a `deep` task under `up` with only `broad` models.
- **Why not chosen**: it keeps the stops this change is meant to remove.

### Alternative C: Keep the needed tier and warn
- **Approach**: a third value `none`, or a warning before the dispatch.
- **Pros**: no unexpected cost or quality change.
- **Cons**: the work waits until the user changes the pool; the needed tier is only decided at launch, so an early warning is a guess.
- **Why not chosen**: the owner dropped `none` because it does not let the work flow.

## Agreed Approach

Alternative A. The owner chose the values `up` and `down` with default `up`. Using the other direction as a last resort is a proposal of this document, made because the owner asked for work that flows; it is confirmed or refused at this review.

## Key Decisions

Decided by the owner:

- Only `up` and `down`; no `none`. The default is `up`.

Proposed here:

- **Other direction as a last resort**, as described above.
- **Stored settings**: `allowTierDown: true` reads as `down`; `false` or a missing value reads as `up`. No settings screen ever offered `allowTierDown`, so a stored `false` is taken as the old default.
- **Weak fit is not an empty tier**: a tier with eligible models of low fit uses its best one (`below-threshold`). Today `allowTierDown` also moves down for a weak fit in the rules, but not on the decider path. Both paths now follow one rule.
- **Halted builds stay halted**: the main agent dispatches the unit again.

Existing requirements this change alters:

- `decider-rules`: "Model choice by rules", "Frontier only by the cut", "Rules session decision", "Effort adjustments".
- `decider-tier-scoring`: "Empty tier on the decider path" (it says a move never goes up), "Visible tier change", "No candidate result", "Model inside the tier".
- `project-settings`: "Project settings defaults" and the reading of stored settings.
- `session-pool`: the session decision, "Pinned launch" and "Launch blocked listeners".

Fix round 4 keeps its own offer of higher tiers.

Out of scope:

- The settings screen for `emptyTier`: #58.
- Telling the dispatching session or the user that a scout, main or Shaping launch has no model.

## Open Questions

- None beyond the proposals above, which this review settles.
