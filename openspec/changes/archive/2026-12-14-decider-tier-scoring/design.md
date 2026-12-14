## Context

The agreed behaviour is in `brainstorm.md`. Today:
- `DeciderPort.decideSession` returns `{ model, effort, reason }`, validated by `validateSessionDecision` (`packages/contracts/src/ports/decider/`).
- The System One wire already asks `model` and `effort` as choice questions whose answers may carry a probability per option (`packages/decider-system-one/src/domain/wire.ts`), but `sessionFrom` drops them.
- `createDecisions().session` (`server/decisions.ts`) walks the entries and calls the rules thunk through `orRules`.
- Effort probabilities become a level only for kind `effort` (`domain/effort-score.ts`, `domain/effort-level.ts`, stored `EffortParameters`).
- `session-pool` `decideLaunch` computes `decideSessionByRules` eagerly and stays pending when the rules find no candidate, before asking the list.
- `decider-rules` holds `SEED_CUTPOINTS`, `tierOf` and `chooseModel` (moves down, then up, never to frontier; rule `fallback`).
- Project settings are validated as a whole, and stored values must hold every key (`validateProjectSettings`).

## Goals / Non-Goals

**Goals:**
- Tier and effort of a session launch from Jev's probabilities and stored cut points, with no threshold in the logic.
- `allowTierDown` applied the same way by the decider path and by the rules.
- Everything `decider-tuning` needs, kept on the decision record.

**Non-Goals:**
- Tuning, a settings screen, reviewer independence (#150), System One question texts, peer load sharing.
- Moving the rules fallback onto the stored tier cut points (it keeps `cutPointsFor`).

## Decisions

1. **Extend the existing session contract; add no decision kind.** `SessionDecisionRequest` gains `offeredTiers`; `SessionDecision` gains an optional answered `tier`, optional `tierProbabilities` (keyed by tier), `modelProbabilities` (an array aligned with `candidates`) and `effortProbabilities` (keyed by effort). An older decider that answers only model and effort still validates.
   - Why an array: a `ModelRef` is not a string key, and the order is already fixed by the request.
   - Alternative rejected: a new `tier` kind, which would need a second API and a second record for one launch.
2. **The tier logic lives in `decider-system-one/src/domain` as pure functions:**
   - `tier-score.ts`: score over the offered tiers.
   - `tier-params.ts`: type, seed, validation.
   - `session-choice.ts`: tier from the cut points, model in tier, tier-down, answered-model path.

   It reuses `tierOf` and `CutPoints` from `@livespec/decider` (already an allowed domain import). `effortLevel` takes `current` as optional; when absent the lowering check is skipped. Same parameters, so there is one effort mapping.
3. **A session-decision service of its own.** `server/session-decision.ts` replaces the `session` member of `createDecisions`, mirroring `effort-decision.ts`; draft building lives in `server/session-record.ts` (as `effort-record.ts`) and the per-entry check (answer → choice) in the domain, so the service stays thin orchestration. The walk and validation stay. After a valid answer the domain choice runs:
   - If it yields a model, that is the decision.
   - If the tier is empty (and `allowTierDown` is off or finds no lower tier), the service hands `orRules` a failure with code `empty-tier`, so the rules still run only through the one helper. The record keeps entry `rules`, the answering entry as `answeredBy`, Jev's probabilities and the requested tier.
   - The rules thunk returns `Result<SessionDecision & RulesTierInfo, NoCandidate>`. A `no-candidate` from it is recorded and returned as error `no-candidate`.
4. **Result shape for the caller.** `DeciderList.decideSession` returns `SessionChoice = SessionDecision & { tier, requestedTier, tierScore?, rule }`. `session-pool` keeps reading `model` and `effort`. `DecisionContext` gains an optional `allowTierDown` (absent = `false`, so the effort path is untouched); frontier comes from `SessionDecisionRequest.frontierAllowed`.
5. **Stored tier parameters.** A new migration `deciders_tier_params` creates `decider_tier_params (mode, basic_max, broad_max, frontier_min)`, with NULL meaning "none", i.e. unreachable. `seed()` writes the missing rows of both parameter sets.
   - Validation: each present cut is finite, from 0 to 3, and they increase; `broadMax` is required.
   - The same migration adds a nullable `tier` JSON column (the tier block: offered tiers, tier and model probabilities, tier score, cut points, requested and used tier, rule) and a nullable `answered_by` column to `decider_decisions`. The existing `effort` column holds the effort block at creation (probabilities, score, parameters, level, `noop` false), so effort data is stored once.
6. **Rules follow `allowTierDown`.**
   - `ChooseModelInput` and `SessionRulesInput` get `allowTierDown`.
   - The tier walk is the cut tier only, or the cut tier then lower tiers nearest first (never frontier); there is no upward step.
   - `ModelRule` `fallback` is renamed `tier-down`. `RulesSessionDecision` adds `requestedTier`.
   - Fix round four keeps its own offer.
7. **Visibility of a tier move.**
   - `decider.decided` gains an optional `tier: { requested, used }`, present only when they differ.
   - The service logs `warn` "tier moved down" with both tiers and the decision kind.
   - The record's tier block holds both tiers and the rule.
8. **`allowTierDown` in project settings.**
   - Added to `ProjectSettings` with default `false`.
   - `validateProjectSettings` fills a missing `allowTierDown` with `false`, so settings stored before this change still parse. The patch validation is unchanged: an unknown key is still refused.
   - `session-pool`'s `projects.settings` port and its composition adapter return it.
9. **`session-pool` launch.**
   - The rules thunk is lazy: `() => decideSessionByRules({... allowTierDown })`.
   - A `no-candidate` error from the list keeps the launch pending (`undefined`).
   - Any other list error falls back to the rules result when it is `ok`, else pending, as today.

## Risks / Trade-offs

- [`allowTierDown` off makes empty tiers common in small pools, so launches stay pending] → the decision is recorded with the tier, score and cut points and published, so the reason is visible; the owner opts in per project.
- [The model probabilities are over all candidates, not conditioned on the tier] → accepted trade-off of the one-request design; recorded for tuning.
- [The rules use window/seed cut points from `decider-rules`, not the stored ones] → kept out of scope; noted for `decider-tuning`.
- [The tier score is on a 0–3 rank scale, while the seed cut points were derived from pi-jev-pilot tier scores on the same scale but a different workload] → seed only; `decider-tuning` recomputes them from livespec records.
- [Renaming `fallback` to `tier-down` touches effort adjustments] → covered by the `decider-rules` delta and its tests.

## Migration Plan

- The `deciders` migration runs at start-up through the existing migration set. Existing decisions keep `tier` NULL.
- Existing project settings read `allowTierDown` as `false`.
- Rollback: revert the code. The extra table and column are ignored by older code.

## Open Questions

- Peer load sharing inside a tier; equal probabilities use the given order.
- When #150 lands, its filter applies to the candidates of the tier before the highest-probability pick.
