## Why

A session launch takes Jev's model and effort as they are, so the tier mix (basic, broad, deep, frontier) has no knob and the effort mix applies only to re-decisions. pi-jev-pilot already turns tier probabilities into a tier with per-mode cut points. Moving session launches to stored, seeded cut points gives `decider-tuning` one place to tune the tier and effort mix, while Jev keeps deciding the tier, the model inside it and the effort.

## What Changes

- The session request asks a `tier` question (`basic`, `broad`, `deep`, plus `frontier` only when the project allows it) next to the `model` and `effort` questions; each answer may carry probabilities.
- Tier score `Σ rank × P̂` over the offered tiers, mapped to a tier by per-mode cut points `basicMax`, `broadMax`, `frontierMin` stored in the `deciders` module and seeded from `SEED_CUTPOINTS`.
- The model is the candidate of that tier with the highest model probability; a candidate outside the tier is never used.
- The effort at creation goes through the effort score and the stored effort cut points shared with the re-decision, without the lowering margin.
- New project setting `allowTierDown` (default `false`), followed by the decider path and the rules: when the tier has no candidate, off means the rules decide (the decider path) or `no-candidate` (the rules), on means the nearest lower tier. No move upward, never silent: recorded, published and logged.

**Model inside the tier (issue #149 scope, owner decision)**
- From: the model inside the tier is chosen by `chooseModel` of `decider-rules`.
- To: the model inside the tier is the one with Jev's highest model probability; `chooseModel` runs only in the rules fallback.
- Reason: rules must not take over a decision Jev can make.
- Impact: non-breaking for callers; replaces one in-scope item and one acceptance criterion of #149.

**Rules tier moves**
- From: `chooseModel` moves to the nearest lower tier, then the nearest higher one.
- To: it moves only downward and only when `allowTierDown` is on; the rule `fallback` is renamed `tier-down`.
- Reason: one tier-move policy for Jev and rules, chosen per project.
- Impact: behaviour change of the rules fallback; a launch whose rules find no candidate in its tier stays pending.

**Session decision contract**
- From: `DeciderPort.decideSession` answers a model, an effort and a reason; `DeciderList.decideSession` takes a rules thunk that returns a decision.
- To: the answer may also carry tier, model and effort probabilities; the list's result adds the tier, the tier score and the rule; the rules thunk returns a `Result` so `no-candidate` reaches the caller.
- Reason: the tier and the tuning data need the probabilities; the rules may now find no candidate.
- Impact: additive for the port and the fake; `session-pool` passes `allowTierDown` and computes the rules lazily.

## Capabilities

### New Capabilities
- `decider-tier-scoring`: tier question, tier score and stored tier cut points, model inside the tier, tier-down policy on the decider path, answer completeness, effort at creation and the tuning record of a session decision.

### Modified Capabilities
- `decider-system-one`: the session request context, the effort level now also at creation, the valid-answer rule for session decisions, and the recorded data and event of a session decision.
- `decider-rules`: model choice moves only downward and only with `allowTierDown`; rule `fallback` renamed `tier-down`; the rules session decision reports the requested tier.
- `domain-contracts`: the session answer carries optional probabilities and their validation; `decider.decided` carries an optional tier move.
- `project-settings`: new setting `allowTierDown`, default `false`, read as `false` when a stored value lacks it.
- `session-pool`: the session decision passes `allowTierDown`, runs the rules only when needed, and stays pending on `no-candidate`.

## Impact

- Code: `packages/contracts` (decider port, validation, event catalog), `packages/decider` (`chooseModel`, session rules), `packages/decider-system-one` (wire, domain, session decision, store), `packages/projects` (settings), `packages/session-pool` (launch decision), `apps/web` composition (settings adapter).
- Database: a new `deciders` migration adds the tier parameters table and a `tier` column on recorded decisions.
- Public API: `DeciderPort` session answer, `DeciderList.decideSession`, project settings.
- No new dependency. Settings screen, tuning and reviewer independence stay out of scope.
