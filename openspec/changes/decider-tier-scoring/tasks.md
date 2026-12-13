## 1. Contracts: session answer, offered tiers and tier event

Blocked by: none

- [x] 1.1 Add `offeredTiers` (with `offeredTiersFor`) to `SessionDecisionRequest`, updating every session request literal and `launch-decision.ts`, and optional `tier`, `tierProbabilities`, `modelProbabilities` and `effortProbabilities` to `SessionDecision` in `packages/contracts/src/ports/decider/port.ts`
- [x] 1.2 Extend `validateSessionDecision` (`validate.ts`) for the answered tier, the three probability sets and their key/length rules, with tests in `validate.test.ts` for every "Decider answer validation" scenario
- [x] 1.3 Make `ScriptedDecider` return the session tier and probabilities as copies (`fake.ts`), with the "Fake returns the session probabilities" test
- [x] 1.4 Add the optional `tier: { requested, used }` to the `decider.decided` payload in `packages/contracts/src/events/catalog.ts`, with the sample type-check test

## 2. Rules: downward-only tier moves behind allowTierDown

Blocked by: 1

- [x] 2.1 Rename `ModelRule` `fallback` to `tier-down` (`candidate.ts`, `effort.ts` `FALLBACK_RULES`) and update the effort tests
- [x] 2.2 Add `allowTierDown` to `ChooseModelInput`; tier walk is the cut tier, then lower tiers nearest first only when it is on; never upward, never frontier (`choose-model.ts`), with tests for every "Model choice by rules" scenario
- [x] 2.3 Add `allowTierDown` to `SessionRulesInput` and `requestedTier` to `RulesSessionDecision` (`session.ts`), with the repeatable-decision and tier-move tests
- [x] 2.4 Add the `empty-tier` scenario to `fallback.test.ts` (the helper itself needs no change)

## 3. Project setting allowTierDown

Blocked by: none

- [x] 3.1 Add `allowTierDown` (default `false`) to `ProjectSettings` and `DEFAULT_PROJECT_SETTINGS` (`packages/projects/src/domain/values.ts`)
- [x] 3.2 Validate it as a boolean in the patch and complete-value checks, filling a missing stored value with `false` (`validate-settings.ts`), with tests for the refusal and the legacy read
- [x] 3.3 Extend the repository contract (`testing/repository-contract.ts`) and the SQLite round-trip for a non-default `allowTierDown` and a legacy row without it

## 4. Decider domain: tier score, tier parameters and session choice

Blocked by: 1, 2

- [x] 4.1 `domain/tier-score.ts`: tier score over the offered tiers (ranks, renormalisation, no score on empty or zero), with "Tier score" tests
- [x] 4.2 `domain/tier-params.ts`: `TierParameters` (per mode, `basicMax`/`frontierMin` optional for none), `TIER_SEED` from `SEED_CUTPOINTS`, `validateTierParameters`, with seed and validation tests
- [x] 4.3 Make `current` optional in `effortLevel` (`domain/effort-level.ts`): no lowering check without it, with the "Session decision has no margin" test
- [x] 4.4 `domain/session-choice.ts`: requested tier (rule `cut` or `answered-tier`), used tier with `allowTierDown`, model inside the tier, `answered-model` path, `empty-tier` and invalid outcomes, effort at creation; tests for every scenario of "Tier from stored cut points", "Tier without a score", "Model inside the tier", "Empty tier on the decider path" and "Answer without a tier"
- [x] 4.5 Extend `DecisionRecord` with the session tier block and `answeredBy` (`domain/records.ts`)

## 5. Decider store: tier parameters and session record

Blocked by: 4

- [ ] 5.1 Add migration `deciders_tier_params`: table `decider_tier_params` and nullable `tier` and `answered_by` columns on `decider_decisions` (`store/migrations.ts`, `schema.ts`), with the migration test
- [ ] 5.2 Add `getTierParameters` / `saveTierParameters` to `DeciderStore` and seed the tier rows in `seed()`, in the SQLite store and the in-memory fake
- [ ] 5.3 Store and parse the session tier block and `answeredBy` (`rows.ts`, `parse-stored.ts`) and extend `testing/store-contract.ts` for both stores

## 6. Decider service: session decision with tier scoring

Blocked by: 5

- [ ] 6.1 Ask the three questions and read all three probability sets in `domain/wire.ts` (`sessionWire`, `sessionFrom`), offered tiers from frontier; update `wire.test.ts`
- [ ] 6.2 Add `offeredTiers` in `sessionRequestFor` and `allowTierDown` to `DecisionContext` (`server/requests.ts`, `server/types.ts`)
- [ ] 6.3 New `server/session-decision.ts` and `server/session-record.ts`, migrating every test that passes a session rules thunk: walk, session choice, `empty-tier` through `orRules`, rules thunk returning `Result`, `no-candidate` recorded and returned, `SessionChoice` result; remove `session` from `decisions.ts`, wire it in `server/index.ts`
- [ ] 6.4 Publish the tier move on `decider.decided` and log the warning (`decision-events.ts`), with the "Visible tier change" tests
- [ ] 6.5 Service tests through `testing/service-kit.ts` for the modified `decider-system-one` scenarios, "Session decision record" and "No candidate result"

## 7. Session pool and composition: pass allowTierDown

Blocked by: 3, 6

- [ ] 7.1 Return `allowTierDown` from the `projects.settings` port (`session-pool/src/server/deps.ts`) and its adapter in `apps/web/src/lib/server/composition/wire-sessions.ts`
- [ ] 7.2 In `launch-decision.ts`, pass `allowTierDown` in the context, make the rules thunk lazy through an optional `sessionRules` seam, stay pending on `no-candidate`; update `testing/testbed.ts`
- [ ] 7.3 Session-pool tests for "Empty tier keeps the session pending" and "Tier down setting reaches the decision"; run `bun run check`
