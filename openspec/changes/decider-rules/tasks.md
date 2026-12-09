## 1. Package scaffold and purity guard

Blocked by: none

- [x] 1.1 Create `packages/decider` (`@livespec/decider`) from `packages/sample`, with `"license": "SEE LICENSE IN LICENSE.md"`, the root export `./src/index.ts`, and the dependency `@livespec/contracts` `workspace:*`
- [x] 1.2 Add `@livespec/decider` to the root `devDependencies` and run `bun install` so `bun.lock` links the workspace
- [x] 1.3 Add `tests/repo/decider-guard.test.ts`, modelled on `model-pools-guard.test.ts`: in `packages/decider/src` (tests excluded), only `@livespec/contracts` and relative imports, and no `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.` or `process.`; include a self-test that an impure file is reported

## 2. Work types, profiles, file inference and fit

Blocked by: 1

- [x] 2.1 Define the `Work` union (shaping, main, scout, implementer, reviewer, verifier) in `packages/decider/src/rules/work.ts`
- [x] 2.2 Table-driven tests and `inferUnitTags(files)` in `packages/decider/src/rules/profile.ts` (frontend, data, infrastructure, none)
- [x] 2.3 Table-driven tests and `workProfile(work)` for every kind, including retry `debugging`, UI main `ui-design`, personas, Shaping sources as `useful`, and duplicate tags keeping their highest weight and first position
- [x] 2.4 Table-driven tests and `fit(scores, needs)` with `FIT_THRESHOLD = 0.6` in `packages/decider/src/rules/fit.ts` (weighted, missing score 0, empty profile 0, 3-decimal rounding)

## 3. Knowledge score, cut points and tier

Blocked by: 2

- [x] 3.1 Table-driven tests and `knowledgeScore(work)` in `packages/decider/src/rules/knowledge.ts`: the bases, the specialist +0.2, and no effect from risk or fix round
- [x] 3.2 `MODE_TARGETS`, `SEED_CUTPOINTS`, `WINDOW_SIZE`, `WINDOW_MIN` and `cutPointsFor(scores, mode, frontierAllowed)` in `packages/decider/src/rules/cutpoints.ts`, ported from pi-jev-pilot; tests for the seed below 100, the window case, last-200 slicing, and the frontier switch off
- [x] 3.3 Table-driven tests and `tierOf(score, cutPoints)` for every mode on the seed

## 4. Fix-loop steps and round-four offer

Blocked by: 1

- [x] 4.1 Table-driven tests and `fixLoopStep(fixRound)` in `packages/decider/src/rules/fix-loop.ts` (rounds 1–3, 4, 5, ≥ 6; `RangeError` below 1 or non-integer)
- [x] 4.2 Tests and `roundFourOffer(candidates, implementerTier, frontierAllowed)`: higher tiers with `low…xhigh`, or the highest allowed tier with `xhigh` only

## 5. Build mode

Blocked by: 2

- [x] 5.1 `BUILD_MODE_SETTINGS` and `decideBuildMode(input)` in `packages/decider/src/rules/build-mode.ts`, tested with the eight-row table from the spec

## 6. Caller contract helper

Blocked by: 1

- [x] 6.1 `orRules(answer, rules)` in `packages/decider/src/fallback.ts`, with a spy test proving the rules are not called on a successful answer and are called once on failure

## 7. Model choice

Blocked by: 2, 4

- [ ] 7.1 Tests and `chooseModel` in `packages/decider/src/rules/choose-model.ts`: cut tier, peer ranking, fallback down then up and never to `frontier`, below-threshold, reviewer/verifier avoiding the implementer, `no-candidate`
- [ ] 7.2 Tests and `chooseRoundFour` over a round-four offer, including the empty offer

## 8. Effort

Blocked by: 2, 4

- [ ] 8.1 Tests and `workEffort` and `decideEffort` in `packages/decider/src/rules/effort.ts`: the work table, risk floor, fallback move, cap `xhigh`, clamp, never `low` before the clamp

## 9. Rules session decision and public API

Blocked by: 3, 5, 6, 7, 8

- [ ] 9.1 Tests and `decideSessionByRules(input)` in `packages/decider/src/rules/session.ts`, combining profile, knowledge score, cut points, model and effort: round-four path limited to the offer's efforts, reviewer avoidance wiring, window and frontier paths, repeatability
- [ ] 9.2 Export the public API from `packages/decider/src/index.ts` and run `bun run check`
