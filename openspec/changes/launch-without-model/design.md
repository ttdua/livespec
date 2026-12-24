## Context

- The tier of a session comes from the decider's answer, or from the rules when no entry answers or the requested tier is empty. Each path has its own tier walk: `tierWalk` in `decider/src/rules/choose-model.ts` and `usedTier` in `decider-system-one/src/domain/session-choice.ts`.
- `decideLaunch` in `session-pool` reads the eligible models and offers only those with a free slot. Neither path can therefore tell an empty tier from a busy one.
- `decisionFor` in `session-pool/src/server/launch.ts` keeps a decision in memory while the launch waits for a slot. It keeps nothing for `no-candidate`, and it does not check a kept model again.
- The scheduler runs when a session opens, ends, is delivered to or frees a slot. `pools.changed`, `project.settings-changed`, `app.settings-changed` and `decider.tuned` are already published, but the pool subscribes to none of them.

## Goals / Non-Goals

**Goals:**

- One tier walk for both paths.
- A busy tier is told apart from an empty one.
- A waiting launch reacts to changes and costs nothing while nothing changes.

**Non-Goals:**

- Changing which candidates are sent to the decider: it still sees the free ones.
- Changing the offer of fix round 4.
- Storing the waiting state: it stays in memory, and a restart asks once more.

## Decisions

**D1. One pure function walks the tiers.** `reachableTier(requested, present, emptyTier)` in `decider/src/rules/tier-walk.ts` returns the tier to use, or nothing. `present` holds the tiers of all eligible models, busy ones included. Both paths call it. Order: the requested tier, then the preferred direction nearest first, then the other direction nearest first; `frontier` only when it is requested. Alternative: a second copy in the decider path, as today; rejected because the two copies already differ for weak fits.

**D2. `EmptyTier` lives in `contracts`.** `projects`, `decider`, `decider-system-one` and `session-pool` all use it, and `projects` does not depend on the decider.

**D3. Busy models are passed next to the free ones.** The rules get `busy` (candidates, because the reviewer rule compares models); the decider path gets `busyTiers`. When the walk ends in a tier with no free model, the result is `no-candidate`. The pool already knows that a model is busy, so it does not report `no-model`. Alternative: offer busy models to the decider and wait for the chosen one; rejected because a launch would then wait although another model of the same tier is free.

**D4. A busy tier on the decider path does not call the rules.** The rules compute their own tier and could pick another one, which would replace a busy model. The decision is recorded like any `no-candidate` after an answer: entry `rules`, `answeredBy`, the requested tier and no used tier.

The tier and effort windows take only the latest session record that chose a model (`answer` is not null) of each session, so a session that is refused or decided again (D10) gives one sample. The store applies the window limit to those launches, not to rows, so refusals do not push samples out of the window.

**D5. Names of the rules.** A move is always `tier-up` or `tier-down`, whatever the fit; `below-threshold` stays for a weak fit inside the requested tier. `tier-up` does not raise the effort, because the model is stronger than needed; `tier-down` still does.

**D6. The implementer's model is avoided only when another one can be used.** The walk runs without that model first, then with it when nothing was reachable. Otherwise a reviewer whose only other model is `frontier` would never start.

**D7. Settings are upgraded on read.** `validateProjectSettings`, used only for stored values, maps the older `allowTierDown` before it validates. No SQL migration: the settings are one JSON value, the versions table holds old rows too, and the next write stores the new shape. A patch that names `allowTierDown` is refused as an unknown setting.

**D8. Subscriptions only kick.** A new unit `launch-triggers.ts` subscribes to the four events and calls `core.kick()` without waiting, because the bus awaits its handlers and an agent start may take long. `pools.changed` of scope `orchestrator` is ignored. A kick during a running pass gives one more pass (existing scheduler behaviour).

**D9. A refusal is kept with a fingerprint of its inputs.** After `no-candidate` the pool keeps a string built from the free and busy candidates, the project mode, frontier and `emptyTier`, `reviewerIndependence`, the priority, the risk signals and a cut point counter. An attempt with the same fingerprint is not asked again. The counter goes up on `decider.tuned`, before the kick; the fingerprint is taken before the decider is asked, so a change during the question is noticed. Only `no-candidate` is kept: other errors may be temporary.

**D10. A kept decision is checked before use.** `decisionFor` reads the eligible models again; when the kept model is not in the session's offer, or no longer offers the kept effort (a model without an effort list keeps it), it drops the decision and decides anew. The offer moves to its own unit `launch-offer.ts`, used by the decision and by this check. Pins are already decided at every attempt.

**D11. A failed scheduler run is cleared.** Today a pass that throws leaves its rejected promise as the current run, so every later run returns it and all waiting work stops until a restart. When a pass throws and a run was asked for meanwhile, the loop logs a warning and makes one more pass, so that request is not lost; otherwise it clears the current run and rethrows. Every retry needs a new request, so a lasting failure does not loop. It is in this change because point 4 of the brainstorm depends on it.

**D12. The round-four rules keep taking a free model of the offer.** Only the decider path waits for a busy tier in round 4; the offer already holds higher tiers only, so either choice is allowed.

## Risks / Trade-offs

- [`up` can cost more] → every move is recorded, published and logged; `down` is available per project.
- [A `deep` task may run on `broad` when nothing higher exists] → rule `tier-down` raises the effort to `xhigh` on the rules path, and the move is visible.
- [A refusal made while every decider entry failed is kept although the decider recovers] → it only matters when all eligible models are `frontier` or the tier is busy; any change of candidates or settings, or a restart, asks again. Editing the decider list publishes no event; noticing it needs a new app event and is left out; tracked in `decider-list-events` (#394).
- [Slots that free often change the free candidates and ask again] → that is a changed input; the number of questions is bounded by slot changes, not by scheduler runs.
- [A busy tier is recorded with entry `rules`, so usage metrics count it as a fallback] → accepted: `no-candidate` results are recorded this way today. One launch may record several, one per changed set of inputs, so the reported fallback share rises while a pool is busy; no tuning step reads that share.
- [More scheduler runs after settings edits] → a pass without waiting requests reads nothing.

## Migration Plan

Deploy as usual. Older settings are read as described in D7. Rolling back after a project's settings were saved makes the older version refuse the stored `emptyTier`; set the value back in the database in that case.

## Open Questions

None.
