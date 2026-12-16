## Design Summary

**Intent.** The model inside a tier should fit what the work needs. Today System One already chooses the model (the `model` Choice question, read as model probabilities; code takes the highest one inside the used tier), but it is asked with a one-line instruction and incomplete facts: it sees each candidate's tier, raw scores and cost, but not what each tag means, how well each candidate covers the work's needs, where the scores come from, which efforts the model supports, or how the project mode should weigh fit against cost. A decider cannot pick well, or explain its pick, from that.

**What changes.** The decider keeps the model choice. This change gives it complete information and the selection criteria the workbench design already fixed (`docs/design/workbench/20-agents.md`):

- **Tag meanings**: the request carries every capability tag and operating trait with its meaning (for example `data`: schemas, migrations, data transformation), so a brief about a migration can be read as a need for `data` even when the rules work profile does not list it.
- **Complete candidates**: each candidate carries, besides tier, scores and cost, its `fit` against the work profile's needs (the rules formula, sent as a fact, as the design doc says "also sent to Jev as context"), whether its scores were set by the user or by a decider, and the efforts that model supports.
- **The model question follows the rubric**: a structured instruction like the tier and effort questions: what to inspect (`work`, `facts`, `workProfile`, `candidates`, the tag meanings) and the focus:
  - match the work's needs (the profile's needs and what the brief implies) against each candidate's scores, by the tag meanings;
  - weigh by the project mode: `budget` the cheapest sufficient candidate, `standard` the best fit then the cheaper, `premium` the best fit;
  - only candidates of the tier used count, so rank within each tier;
  - the implementer's model and `reviewerIndependence` are context, not a rule.
  Each option's criterion summarises the candidate (tier, cost, fit, strongest tags).
- **Rubric version 2**: the session questions change, so the rubric version is raised. Nothing is released yet, so no stored decision of version 1 has to be kept or migrated.

**Goals.** The decider has everything needed to choose the model by fit and mode; the choice stays explainable from the request and the record.

**Non-goals.**
- `need:<tag>` questions and code-side needs merging (proposed in #182, dropped: the decider infers needs from the brief while choosing the model).
- Choosing the model inside the tier in code: the decider's valid answer stays final (`decider-system-one` › *Valid answer is final*; `decider-tier-scoring` › *Model inside the tier* unchanged).
- Any change to the rules path (`decider-rules` › *Model choice by rules*, *Peer ranking*, *Reviewer avoids the implementer's model*).
- Real implementation areas for the change main session (`areas: []`, `ui: false`): the brief carries that information.
- A brief for scout sessions.

**Anti-goals.** A hard reviewer-independence gate on the decider path: `reviewerIndependence` stays a reference (`decider-system-one` › *Request context*, scenario *Answer naming the implementer's model stays final*). A rule that narrows, ranks or replaces the decider's pick.

**Existing requirements involved.**
- `decider-system-one` › *Request context* (candidate fields sent, the `model` Choice question): altered, as the candidate state and the model question gain fields.
- `decider-system-one` › *Session rubric*, *Rubric version*: altered, as the model question joins the versioned rubric and the version becomes 2.
- `decider-tier-scoring` › *Model inside the tier*: unchanged (no rule ranks the model; the highest probability in the used tier wins).
- `decider-rules` › *Fit*: reused as the formula of the `fit` fact, unchanged.
- `model-pools` › *Candidates for a decision* and `session-pool` launch decision: the candidate gains the score source and the supported efforts (the pool computes the efforts today and drops them before the request).

**Acceptance (restated from #182 for this approach).**
- A request for a brief about a migration carries the brief, the tag meanings, and per candidate the `data` score, the fit and the cost; a scripted answer preferring the higher-`data` in-tier candidate chooses it.
- Without a decider answer, the rules choose exactly as today.
- No candidate outside the used tier is ever chosen.

## Alternatives Considered

### Alternative A: Need questions and model chosen by fit in code (the #182 proposal)
- **Approach**: ask one `noul` per tag (`need:<tag>`), merge the needs above a stored threshold with the rules profile, drop the `model` question, and choose inside the tier by fit, then cost, then order.
- **Pros**: deterministic and testable pick; needs recorded for tuning.
- **Cons**: takes the model choice away from the decider; 14 extra questions per request; a new stored, seeded threshold per mode (schema change); rewrites *Model inside the tier*.
- **Why not chosen**: the owner keeps the model choice with the decider; the gap is missing information, not who decides.

### Alternative B: Better instruction only
- **Approach**: rewrite the `model` question's instruction, send nothing new.
- **Pros**: smallest change.
- **Cons**: the decider still lacks tag meanings, fit, score source and per-model efforts, so it cannot judge fit.
- **Why not chosen**: an instruction cannot ask for a judgement on facts the request does not carry.

### Alternative C: Complete information plus a rubric model question (chosen)
- **Approach**: as in the Design Summary.
- **Pros**: the decider decides with full facts and the design's selection criteria; no rule overrides it; no schema change; the rules path untouched.
- **Cons**: the pick itself is the decider's, testable only through scripted answers.

## Agreed Approach

Alternative C. The owner decided that the decider keeps the model choice and that `reviewerIndependence` is only a reference, so the work is to make the request complete: tag meanings, full candidate facts (fit, score source, efforts), and a rubric model question carrying the fit and mode criteria from the workbench design.

## Key Decisions

1. The decider chooses the model; code keeps taking the highest probability inside the used tier (owner).
2. `reviewerIndependence` is context only, never a gate on the decider path (owner).
3. The rules path is unchanged (owner).
4. Needs are inferred by the decider from the brief and the tag meanings; no `need:<tag>` questions, no stored need threshold (agreed).
5. The model question's focus states the mode policy from the workbench design: `budget` cheapest sufficient, `standard` best fit then cheaper, `premium` best fit (my call, from the design doc; accepted).
6. `fit` is sent per candidate as a fact computed with the rules formula on the work profile's needs (my call, from the design doc; accepted).
7. Candidates also carry the score source and their own supported efforts (my call; accepted).
8. The rubric version becomes 2 (required by *Rubric version*); no released data exists, so no compatibility work for version 1 records (owner).
9. Real implementation areas for the main session and a scout brief stay out of scope (my call; accepted).

## Open Questions

None.
