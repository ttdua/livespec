## Design Summary

`decider-rules` is the built-in, last-resort decider of the workbench. It only runs when no entry of the decider list (#36) gives a valid answer. A valid decider answer is always final: the rules never run before it to narrow or pre-pick, and never after it to raise, cap or replace it. That guarantee is enforced by the caller contract.

The rules are pure functions with no I/O. They decide:

- **Work profiles.** A profile is the tags a piece of work needs, each with a weight (`core` 1.0, `useful` 0.5). There is one for a Shaping, a change, a unit and each session kind. Profiles are also sent to deciders as context (by #36).
- **Model.** Steps, in order:
  - A **knowledge score** for the launch, computed from its profile.
  - **Cut points** for the project mode turn the score into a tier, so the long-run mix stays near the mode's target tier mix. This follows pi-jev-pilot ADR 0008/0010.
  - Among candidates of that tier with `fit = Σ weight × score / Σ weight` at least 0.6, the best `fit` wins.
  - A reviewer or verifier avoids the implementer's model when another candidate exists.
  - If the tier has no usable candidate, the choice moves down to a lower tier, and never to `frontier`.
- **Effort.** Effort comes from the care the work needs: how much it must cover, how uncertain it is, how much verification it needs, what a miss costs, earlier failures, and real-world risk. It does not come from the role's apparent size. The levels lean high, there is a risk floor `high` and a ceiling `xhigh`, and the result is clamped to the efforts the model offers.
- **Build mode per unit.** A unit goes to a subagent when the change has 3 or more units, its difficulty is medium or higher, the main session's context is at least 60% full, or the main model does not fit. Otherwise it is built inline.
- **Fix-loop constraints.** Round 4 picks only from higher tiers (or the highest allowed tier when already there, at `xhigh`). Round 5 runs at `max`.
- **Recorded rule.** Every result names the rule that decided it, for the decision record.

Why: when Jev is unavailable, work must still start, and the fallback must not quietly produce sloppy sessions. A wrong fallback that under-works costs a redo, which is worse than spending a few extra tokens.

What tier and effort control (confirmed in research, Anthropic effort docs and pi-jev-pilot ADR 0010):

| | Tier (model) | Effort (session) |
|---|---|---|
| Controls | what the model knows; quality of each judgement | how much the session does: thinking depth, number of tool calls, self-verification, carrying the work through |
| Too low | wrong for lack of knowledge | gaps for lack of work: reads fewer files, skips verification, stops early |
| Too high | pays for unused knowledge | overthinking, scope creep, cost |

The two axes compensate only partly. A smaller model at high effort does well on diligent, low-knowledge work such as a scout sweep. More effort cannot replace missing knowledge, and a large model at low effort still under-works.

Existing requirements involved (no specified requirement is altered):

- `domain-contracts` › Decider decisions and Decider answer validation: `DeciderPort` shapes, `TagNeed`, `NEED_WEIGHTS`, `ModelCandidate`, `EFFORTS`, `BUILD_MODES`.
- `model-pools` › Candidates for a decision (eligibility: enabled, free slot, tier present, frontier switch) and Offered efforts (the clamp range). The rules take these candidates as given and do not re-check eligibility.

## Alternatives Considered

### Alternative A: Tier by mix deficit
- **Approach**: pick the tier whose recent share is furthest below the mode's target, then the best `fit` in it.
- **Pros**: simple; holds the mix without any score.
- **Cons**: the tier ignores what the work needs, so a hard unit can land on `basic` just because `basic` is under target. It departs from pi-jev-pilot, which the user runs.
- **Why not chosen**: it does not behave like pi-jev-pilot, and it lets the mix override the work.

### Alternative B: Effort by role, with additive steps
- **Approach**: base effort per role (scout `low`, implementer `medium`, …), plus or minus steps for difficulty, attempts and risk tags.
- **Pros**: easy to tabulate.
- **Cons**: it treats a role as a size of work. Scouts investigate unfamiliar code, where a miss is the main cost, and `low` effort means fewer tool calls and skipped verification. Risk from code tags (`security`, `data`) is not the pi-jev-pilot meaning of `risky` (acting on a real system).
- **Why not chosen**: it produces exactly the shallow, incomplete work the fallback must avoid.

### Alternative C: Knowledge score with cut points, care-based effort (chosen)
- **Approach**: the pi-jev-pilot worker decision with the decider's answers approximated from the work profile. The knowledge score feeds cut points for the tier, and effort comes from care factors, leaning high.
- **Pros**: same model and vocabulary as pi-jev-pilot; tier and effort stay independent; the mix is held over time; no sloppy fallback sessions.
- **Cons**: an approximated knowledge score is coarse; the seed cut points were calibrated on Jev's probabilities, not on rule scores; leaning high costs more tokens on the rare fallback launches.

## Agreed Approach

Alternative C. It mirrors how pi-jev-pilot decides a worker launch, keeps tier (knowledge) and effort (care) on separate axes as the design requires, and chooses effort for completeness rather than for speed, because the fallback runs rarely and a miss costs a redo.

## Key Decisions

- The rules are the code fallback only. They do not tell Jev how to decide; Jev uses its own rubrics and receives profiles and `fit` as context.
- Effort reflects the care the work needs (coverage, uncertainty, verification, cost of a miss, failures, real-world risk), not the role's apparent size.
- The rules never choose `low`. `low` fits only a lookup with a known target, which the rules cannot recognise from a profile. A decider may still choose `low`.
- Effort leans high:
  - investigation (scout), review and verification: `high`
  - specify and plan work, Shaping, and retries: `xhigh`
  - implementation: from unit difficulty (`medium` / `high` / `xhigh`)
- Risk floor `high` means acting on a real system with lasting effect (the pi-jev-pilot `risky` meaning). Ceiling `xhigh`. `max` is set only in fix-loop round 5.
- The tier comes from a knowledge score and per-mode cut points, as in pi-jev-pilot. Risk and effort never move the tier.
- Mode affects the tier only, through its target mix. `frontier` is used only when the project's frontier switch is on and within its cap. A fallback move never goes to `frontier`.
- Model peers: the best `fit` at or above 0.6. A reviewer or verifier avoids the implementer's model when another candidate exists.
- Build mode follows the issue's rule. A unit-level override from the user wins.
- Every result names the rule that decided it.

## Open Questions

- Handed to `decider-system-one` (#36), not this change: Jev's `effort` rubric rates "a search that lists what it finds" as `low`. A scout brief worded as a plain search may get `low` from Jev and under-investigate. The brief or the rubric context sent to Jev should make clear that a scout must cover an unfamiliar area completely.
