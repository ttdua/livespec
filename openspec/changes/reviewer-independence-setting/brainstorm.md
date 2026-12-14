## Design Summary

**Intent.** Let the user decide whether a reviewer or verifier may use the model that implemented the work. Today the rules fallback always steers a reviewer or verifier away from the implementer's model. With a small model pool, and especially with a pool per tier, that pushes the reviewer to a tier the work does not need, sometimes below the implementer's tier. The owner wants the rule optional and off by default.

**What the user gets.**

- One app-wide switch, `reviewerIndependence`, off by default. It covers both reviewers and verifiers.
- **Off:** the implementer's model is an ordinary candidate for a reviewer or verifier. The rules choose by fit, tier and cost, exactly as for every other role.
- **On:** the current behaviour. The rules drop the implementer's model whenever another candidate remains, and keep it when it is the only one.
- Jev (the decider list) is told whether independence is wanted. **Jev's valid answer stays the final decision in both cases**: no rule narrows the candidates before Jev or replaces its answer after.
- A change of the switch applies to the next decision. Running sessions are not touched.
- The current value can be read for the settings screen (the toggle itself belongs to `ui-settings-pools` #58).

**Existing requirements involved.**

- `project-settings` › "App settings defaults": app settings are `projectsRoot` and `limits`. **Altered:** a third setting `reviewerIndependence` with default `false`, and stored settings that lack it read as `false`.
- `project-settings` › "Changing app settings" and "Settings history": the new setting follows the same patch validation, versioning, history and `app.settings-changed` rules. Not altered; only extended with the new name.
- `decider-rules` › "Reviewer avoids the implementer's model": **altered** from "always" to "only when independence is on". Its three scenarios hold unchanged when the setting is on and are reworded to say so. A new scenario covers the off case.
- `decider-system-one` › "Request context": **altered** so the request context also carries the independence setting. "Valid answer is final" is unchanged.
- `decider-tier-scoring` › "Reviewer has no restriction by default": already says Jev's path has no restriction. Unchanged and consistent with this change.

**Check of other changes (open question 1).** Nothing outside the decider assumes that a reviewer always differs from the implementer's model, so no other spec needs a note.

- `session-pool` (#42, merged): its spec never requires a different model. Its code only forwards the implementer's model into the decision request (`launch-decision.ts`). Its spec does need the composition root to pass the new value, which is in scope for this change.
- `fix-loop` (#43, open): the issue and both linked design sections (`01-workflow.md` › Fix loop, `20-agents.md` › Fix loop and escalation) require a **fresh** reviewer session for every re-review, not a different model. Round 4 moves the *implementer* to a higher tier and does not depend on this rule.
- Role prompts (`reviewer`, `verifier`, `reviewing`) say "independent" in the sense of a separate, read-only session, not a different model. They stay as they are.
- The design doc `20-agents.md` still calls the rule a hard rule in three places (lines 849, 1085 and 1159/1166). These are updated to say the rule is optional and off by default.

**Goals.** The switch exists, defaults to off, survives restarts, is versioned and announced, and is honoured by the rules fallback and told to Jev at every decision.

**Non-goals.** A per-project switch; the settings screen; changes to tier or fix-loop rules; independence by provider or lab.

**Anti-goals.** Any code that overrides or filters Jev's answer because of the switch. Resetting a value the user changed when app settings are ensured again.

## Alternatives Considered

### Alternative A: Two switches, one for reviewers and one for verifiers
- **Approach**: `reviewerIndependence` and `verifierIndependence`, each off by default.
- **Pros**: finer control.
- **Cons**: two toggles on the settings screen for one reason; more scenarios and more settings history noise.
- **Why not chosen**: both roles judge the implementer's work for the same reason. The owner confirmed that one switch is enough.

### Alternative B: Name the switch `allowSameModelReview`, default true
- **Approach**: the inverse meaning: on permits the same model.
- **Pros**: the default is "on", which some UIs read as "nothing restricted".
- **Cons**: inverts the wording of the issue, its acceptance criteria and the existing rule name ("Reviewer avoids the implementer's model").
- **Why not chosen**: the owner agreed to `reviewerIndependence` (on = enforce).

### Alternative C: Enforce the switch on Jev's answer as well
- **Approach**: when on, refuse a Jev answer that names the implementer's model, as the old "hard rule regardless of Jev" text said.
- **Pros**: one behaviour on both paths.
- **Cons**: breaks "Jev decides; rules are only the fallback" and the "Valid answer is final" requirement.
- **Why not chosen**: the owner confirmed that Jev stays the final source of the decision; the switch reaches Jev only as context.

## Agreed Approach

One app-wide boolean `reviewerIndependence`, default `false`, stored with the other app settings (versioned, in the history, announced by `app.settings-changed`). The rules fallback applies "avoid the implementer's model" only when it is on. Jev receives the value as context and its valid answer stays final. The value is read at each decision, so the next decision after a change uses it. This is the issue's scope with the open questions settled as above (not alternatives A, B or C).

## Key Decisions

- One switch for reviewer and verifier (owner).
- Name `reviewerIndependence`, on = enforce, default `false` (owner).
- Jev remains the final source of the decision; the switch is context only on that path (owner).
- No other change spec assumes a different reviewer model; only `20-agents.md` wording is updated (checked: `session-pool` spec and code, `fix-loop` issue #43 and the fix-loop design sections, role prompts).
- Settings stored before this change read the switch as `false` (follows the issue's acceptance: a fresh database is `false`, and ensuring again does not reset a changed value).

## Open Questions

None.
