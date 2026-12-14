# Decider Tier Scoring Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** A session launch takes its tier and effort from Jev's probabilities through stored, seeded cut points, its model as the highest-probability candidate inside that tier, and moves to a lower tier only when the project's `allowTierDown` allows it, visibly.

**Architecture:**
- Pure tier logic lives in `packages/decider-system-one/src/domain` (tier score, tier parameters, session choice).
- A new `server/session-decision.ts` runs the walk, the choice and the rules fallback through `orRules`, then records and publishes.
- The rules (`@livespec/decider`) and project settings gain `allowTierDown`. `session-pool` passes it and calls the rules lazily.

**Tech Stack:** Bun, TypeScript, `bun:test`, Kysely/SQLite through `@livespec/store`, valibot for stored rows.

## Global Constraints

- Bun only (`bun test`, `bun run check`). Exact versions. No new dependency.
- `packages/decider` and `packages/decider-system-one/src/domain` stay pure. No `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.` or `process.`. Imports are limited to `@livespec/contracts`, `@livespec/decider` and relative paths. The repo guards are `tests/repo/decider-guard.test.ts` and `tests/repo/decider-system-one-guard.test.ts`.
- Seed values:
  - Tier cut points (`basicMax` / `broadMax` / `frontierMin`): `budget` 1.36 / 1.868 / none, `standard` 1.045 / 1.636 / 2.055, `premium` none / 1.36 / 1.984.
  - Effort cut points: `lowMax` 0.38, `mediumMax` 0.98, `highMax` 1.83, `lowerMargin` 0.1.
- Tier ranks are `basic` 0, `broad` 1, `deep` 2, `frontier` 3. Scores are rounded to 3 decimals.
- No suppression comments in production code (see `lint/exceptions.json`). Logs and spans go through `Logger`/`Tracer`.
- Follow `coding-standards` and `ddd-standards`. TDD: write the failing test first.
- Every task ends with `bun run typecheck` green across the repo: a task that changes a shared type updates every consumer it breaks (listed in its Files), so each commit is green.
- Behaviour risk: the default `allowTierDown: false` removes the rules' tier moves; existing `session-pool` and `tests/web` cases that relied on a move are fixed in the task that changes the behaviour (Task 2 for the rules, Task 7 for the launch).

## Review Focus

1. **Answered model with a tier-down, no model probabilities.** The used tier is the lower tier. The answered model is accepted only when it is in that lower tier. Test in Task 4 step 4.
2. **Request whose candidates cover only some tiers.** The offered tiers stay `basic`/`broad`/`deep` regardless. An empty requested tier must never pick a model from another tier silently. Tests in Task 4 steps 4–5.
3. **Probabilities that sum to 0 or are all on unoffered keys.** No score. A tier score of `NaN` is never possible. Test in Task 4 step 1.
4. **Stored settings rows written before `allowTierDown` existed.** They must still read, as `false`. Test in Task 3 step 4.
5. **The rules thunk is called lazily.** `decideSessionByRules` must not run when Jev's answer decides. Test in Task 7 step 4.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `SessionDecisionRequest` (`packages/contracts/src/ports/decider/port.ts`) | modified | adds `readonly offeredTiers: readonly ModelTier[]` | yes |
| `SessionDecision` (same file) | modified | `{ model: ModelRef; effort: Effort; reason: string; tier?: ModelTier; tierProbabilities?: Readonly<Partial<Record<ModelTier, number>>>; modelProbabilities?: readonly number[] /* aligned with request.candidates */; effortProbabilities?: Readonly<Partial<Record<Effort, number>>> }` | yes |
| `validateSessionDecision` | modified | same signature. Adds checks: `tier` ∈ `offeredTiers`; `tierProbabilities` keys = `offeredTiers`; `modelProbabilities.length` = candidates; `effortProbabilities` keys = `offeredEfforts`; each value finite in [0,1] | yes |
| `decider.decided` payload (`packages/contracts/src/events/catalog.ts`) | modified | adds `readonly tier?: { readonly requested: ModelTier; readonly used: ModelTier }` | yes |
| `ModelRule` (`packages/decider/src/rules/candidate.ts`) | modified | `"cut" \| "frontier" \| "tier-down" \| "below-threshold" \| "fix-round-four"` | yes |
| `ChooseModelInput` | modified | adds `readonly allowTierDown: boolean` | yes |
| `SessionRulesInput` | modified | adds `readonly allowTierDown: boolean` | yes |
| `RulesSessionDecision` | modified | adds `readonly requestedTier: ModelTier` | yes |
| `ProjectSettings` (`packages/projects/src/domain/values.ts`) | modified | adds `allowTierDown: boolean`, default `false`; a stored value without it reads `false` | yes |
| `TierParameters` (`decider-system-one/src/domain/tier-params.ts`) | new | `{ readonly mode: ProjectMode; readonly basicMax?: number; readonly broadMax: number; readonly frontierMin?: number }`; absent = none | yes (exported from package root) |
| `TIER_SEED`, `validateTierParameters` | new | `readonly TierParameters[]`; `(p) => Result<TierParameters, DomainError<"invalid-parameters">>` | yes |
| `tierScore` (`domain/tier-score.ts`) | new | `(p: Readonly<Partial<Record<ModelTier, number>>> \| undefined, offered: readonly ModelTier[]) => number \| undefined` | no |
| `effortLevel` input | modified | `current?: Effort`; absent → no lowering check | no |
| `SessionTierRule` | new | `"cut" \| "answered-tier" \| "answered-model" \| "tier-down"` (decider path) | yes |
| `SessionChoiceInput` / `chooseSession` (`domain/session-choice.ts`) | new | `chooseSession(i: { answer: SessionDecision; request: SessionDecisionRequest; tierParams: TierParameters; effortParams: EffortParameters; allowTierDown: boolean }) => { kind: "chosen"; model: ModelRef; effort: EffortChoiceData; tier: SessionTierBlock } \| { kind: "empty-tier"; effort: EffortChoiceData; tier: SessionTierBlock } \| { kind: "invalid"; reason: string }` where `EffortChoiceData = { level: Effort; score?: number; probabilities?: Readonly<Partial<Record<Effort, number>>> }`; frontier from `request.frontierAllowed` | no |
| `SessionTierBlock` (`domain/records.ts`) | new | `{ offeredTiers: readonly ModelTier[]; tierProbabilities?: Readonly<Partial<Record<ModelTier, number>>>; tierScore?: number; cutPoints: TierParameters; requested: ModelTier; used?: ModelTier /* absent on no-candidate */; rule: SessionTierRule \| ModelRule; modelProbabilities?: readonly number[] }`; effort data goes in the existing `DecisionRecord.effort` block (probabilities, score, params, level, `noop: false`) | yes |
| `DecisionRecord` | modified | adds `readonly tier?: SessionTierBlock; readonly answeredBy?: string`; `effort` is also set on session decisions | yes |
| `DeciderStore` (`server/ports.ts`) | modified | adds `getTierParameters(mode): Promise<TierParameters \| undefined>`, `saveTierParameters(p): Promise<Result<void, DomainError<"invalid-parameters">>>`; `seed()` also writes missing tier rows | yes |
| SQLite schema, migration `202612200000_deciders_tier_params` | new | `decider_tier_params (mode text primary key, basic_max real null, broad_max real not null, frontier_min real null)`; `alter table decider_decisions add column tier text` (JSON of `SessionTierBlock`; NULL = none) and `add column answered_by text` (NULL = none) | no |
| `DecisionContext` (`server/types.ts`) | modified | adds `readonly allowTierDown?: boolean` (absent = `false`; effort callers unchanged) | yes |
| `SessionChoice` + `DeciderList.decideSession` | new / modified | `SessionChoice = SessionDecision & { tier: ModelTier; requestedTier: ModelTier; tierScore?: number; rule: SessionTierRule \| ModelRule }`; `decideSession(req, ctx, rules: () => Result<RulesSessionDecision, DomainError<"no-candidate">>): DecisionResult<SessionChoice>`; `DecisionError` adds `"no-candidate"` | yes |
| `session-pool` `projects.settings` port (`server/deps.ts`) | modified | returns `{ mode; frontier; allowTierDown: boolean }` | no |
| `session-pool` `SessionPoolDeps.sessionRules` (`server/deps.ts`) | new | optional `(input: SessionRulesInput) => Result<RulesSessionDecision, DomainError<"no-candidate">>`, default `decideSessionByRules`; a test seam for the lazy-rules and `allowTierDown` checks | no |
| `offeredTiersFor` (`packages/contracts/src/ports/decider/offered-tiers.ts`) | new | `(frontierAllowed: boolean) => readonly ModelTier[]`: `basic`, `broad`, `deep` (+ `frontier`) | yes |

---

## Task 1: Contracts for the session answer — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/contracts/src/ports/decider/offered-tiers.ts` (+ test), exported from the contracts root
- Modify: `packages/contracts/src/ports/decider/port.ts`, `validate.ts`, `fake.ts`, `packages/contracts/src/events/catalog.ts`, `packages/contracts/src/testing/decider.ts`, `packages/decider-system-one/src/testing/service-kit.ts` (`sessionRequest`), `packages/session-pool/src/server/launch-decision.ts` (`request()` sets `offeredTiers: offeredTiersFor(settings.frontier)`)
- Test: `packages/contracts/src/ports/decider/validate.test.ts`, `fake.test.ts`, `packages/contracts/src/events/catalog.test.ts`; fixture updates in `packages/decider-system-one/src/domain/wire.test.ts`, `server/walk.test.ts`, `server/system-one-client.test.ts`

**Interfaces:** Produces `SessionDecisionRequest.offeredTiers`, `SessionDecision` probabilities, and the `decider.decided` `tier` (see Contracts).

- [ ] **Step 1:** Write the failing tests in `validate.test.ts`:
  - `"session answer carries probabilities"`: offered tiers `basic`/`broad`/`deep`, two candidates, `tierProbabilities` 0.2/0.5/0.3, `modelProbabilities` [0.7, 0.3], effort probabilities over the offered efforts. Expect `ok` with equal values. A second answer without probabilities is `ok` without them.
  - `"invalid session probabilities are invalid"`: `tier: "frontier"` not offered; `tierProbabilities` with `frontier`; `modelProbabilities` of length 1; no `effort`. Each gives `invalid-answer`.
- [ ] **Step 2:** Run `bun test packages/contracts/src/ports/decider`. Expected: FAIL.
- [ ] **Step 3:** Implement the shape changes in `port.ts` and the checks in `validateSessionDecision`. Reuse the existing `validateProbabilities` pattern, generalised over the option list. Add `offeredTiersFor`. Update every `SessionDecisionRequest` literal listed in Files to carry `offeredTiers` (only session requests; effort requests also have `offeredEfforts` and stay unchanged).
- [ ] **Step 4:** Add `"fake returns the session probabilities"`. Arrange a session answer with `tier` and all probabilities, ask, and expect equal values that are not the same object (`not.toBe`). Then add the `catalog.test.ts` sample: `decider.decided` with `tier: { requested: "deep", used: "broad" }`, and one without, both type-checking. Make both pass.
- [ ] **Step 5:** Run `bun test packages/contracts packages/decider-system-one packages/session-pool` and `bun run typecheck`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(contracts): carry tier, model and effort probabilities in session answers`.

---

## Task 2: Rules move only downward behind allowTierDown — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Normal
**Blocked by:** Task 1 (added: both tasks edit `packages/session-pool/src/server/launch-decision.ts`)

**Files:**
- Modify: `packages/decider/src/rules/candidate.ts`, `choose-model.ts`, `effort.ts`, `session.ts`, `packages/session-pool/src/server/launch-decision.ts` (pass `allowTierDown: false` until Task 7 reads the setting)
- Test: `choose-model.test.ts`, `effort.test.ts`, `session.test.ts`, `packages/decider/src/fallback.test.ts`; fix `packages/session-pool` tests that relied on a rules tier move

**Interfaces:** Produces `ModelRule` with `tier-down`, plus `allowTierDown` on `ChooseModelInput` and `SessionRulesInput`, and `RulesSessionDecision.requestedTier`.

- [ ] **Step 1:** Update `choose-model.test.ts` to the delta "Model choice by rules":
  - existing cases pass `allowTierDown: true` and expect rule `tier-down` where they expected `fallback`;
  - add `"no move with tier down off"` (deep 0.4 vs broad 0.9 → deep, `below-threshold`);
  - add `"empty tier with tier down off"` (`no-candidate`);
  - change `"tier moves up when nothing below fits"` to expect `no-candidate`;
  - reviewer and verifier cases keep their candidates in the cut tier.
- [ ] **Step 2:** Run `bun test packages/decider`. Expected: FAIL.
- [ ] **Step 3:** Rename `fallback` to `tier-down` (`candidate.ts`, `FALLBACK_RULES` in `effort.ts`). `tierWalk(cut, allowTierDown)` returns `[cut]`, or `[cut, ...lower nearest first, no frontier]`. Thread `allowTierDown` through `chooseModel` and `SessionRulesInput`. Add `requestedTier: tierOf(score, cutPoints)` to `RulesSessionDecision`.
- [ ] **Step 4:** Add tests:
  - `session.test.ts`: `"decision is complete and repeatable"` asserts `requestedTier`; `"tier move is reported"` (cut `deep`, model from `broad`, rule `tier-down`).
  - `effort.test.ts`: `tier-down` raises to `xhigh` with rule `fallback-move`.
  - `fallback.test.ts`: `"empty tier"` (a failure with code `empty-tier` calls the rules once, source `rules`).
- [ ] **Step 5:** Run `bun test packages/decider packages/session-pool tests/repo/decider-guard.test.ts` and `bun run typecheck`. Expected: PASS; any session-pool test that expected a tier move is updated to the downward-only behaviour.
- [ ] **Step 6:** Commit `feat(decider): move tiers only downward behind allowTierDown`.

---

## Task 3: Project setting allowTierDown — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/projects/src/domain/values.ts`, `validate-settings.ts`, `packages/projects/src/testing/repository-contract.ts`
- Test: `packages/projects/src/domain/validate-settings.test.ts`, `project-settings.test.ts`, the SQLite repository test under `packages/projects/src/store/`

**Interfaces:** Produces `ProjectSettings.allowTierDown`.

- [ ] **Step 1:** Write the failing tests:
  - defaults include `allowTierDown: false`;
  - a patch with `allowTierDown: "yes"` gives an issue at `settings.allowTierDown`;
  - a patch with `true` stores it, and the event's `changed` includes `allowTierDown`;
  - `validateProjectSettings` of a complete value without `allowTierDown` gives `ok` with `false`.
- [ ] **Step 2:** Run `bun test packages/projects`. Expected: FAIL.
- [ ] **Step 3:** Add the field and the `projectField("allowTierDown", bool)` check. In `validateProjectSettings`, exclude `allowTierDown` from `requireKeys` and default it to `false` when absent.
- [ ] **Step 4:** In `repository-contract.ts`, set a non-default `allowTierDown: true` in the round-trip. Add a SQLite test that writes a legacy settings JSON without the key and reads `false`.
- [ ] **Step 5:** Run `bun test packages/projects tests/repo/projects-guard.test.ts` and `bun run typecheck`. Expected: PASS (`ProjectSettings` literals elsewhere, if any, get `allowTierDown`).
- [ ] **Step 6:** Commit `feat(projects): add the allowTierDown project setting`.

---

## Task 4: Decider domain for tier scoring — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4, 4.5
**Difficulty:** Hard
**Blocked by:** Task 1, Task 2

**Files:**
- Create: `packages/decider-system-one/src/domain/tier-score.ts`, `tier-params.ts`, `session-choice.ts` (split into `requestedTier`, `usedTier`, `modelInTier`, `effortAtCreation`), plus their `.test.ts` files
- Modify: `domain/effort-level.ts`, `domain/effort-level.test.ts`, `domain/records.ts`, `packages/decider-system-one/src/index.ts` (export `TierParameters`, `TIER_SEED`, `validateTierParameters`, `SessionTierBlock`, `SessionTierRule`)

**Interfaces:**
- Consumes: `SessionDecision` and `SessionDecisionRequest` (Task 1); `tierOf` and `CutPoints` from `@livespec/decider`.
- Produces: `tierScore`, `TierParameters`, `TIER_SEED`, `validateTierParameters`, `chooseSession`, `SessionTierBlock`.

- [ ] **Step 1:** Write `tier-score.test.ts`: 0.2/0.5/0.3 → 1.1; 0.1/0.2/0.5 → 1.5; all zero → `undefined`; `undefined` → `undefined`. Write `tier-params.test.ts`: the seed values per mode (the scenario "Seed values"); `basicMax` 1.5 with `broadMax` 1.2 → `invalid-parameters`; a cut of 3.5 → invalid; a missing `broadMax` is rejected by type.
- [ ] **Step 2:** Run `bun test packages/decider-system-one/src/domain`. Expected: FAIL. Then implement `tierScore` (mirror `effortScore`) and `tier-params.ts`. Derive `TIER_SEED` from `SEED_CUTPOINTS`, mapping `±Infinity` to absent. Run again: PASS.
- [ ] **Step 3:** Add to `effort-level.test.ts`: `"session decision has no margin"` (score 0.95, no `current`, gives `medium`). Make `current` optional so the lowering branch is skipped when it is absent. Run: PASS.
- [ ] **Step 4:** Write `session-choice.test.ts` with one test per scenario of the tier-scoring spec:
  - Tier from stored cut points: all 5 scenarios.
  - Tier without a score: both scenarios.
  - Model inside the tier: all 5, including "answered model in the lower tier after a move" and "reviewer has no restriction by default".
  - Empty tier on the decider path: the decider-path part of all 3 (the result is `kind: "empty-tier"` when the rules must decide), plus an explicit "never upward" test (requested `basic`, only `broad`/`deep`, `allowTierDown` on → `empty-tier`) and a "never to frontier" test (requested `deep` empty, only `frontier` and `basic` → `basic`).
  - Answer without a tier: all 3.
  - Effort at creation: all 3.

  Cut points are built from `TierParameters` with absent as `±Infinity`, and frontier off forces `frontierMin = Infinity`.
- [ ] **Step 5:** Run the test. Expected: FAIL. Implement `chooseSession` in `session-choice.ts` as small functions:
  - `requestedTier` (score → `tierOf` with rule `cut`; else answered tier → `answered-tier`; else neither → `answered-model` path; probabilities with no score and no tier → invalid);
  - `usedTier` (requested tier when it has a candidate; else nearest lower with a candidate when `allowTierDown`, never `frontier`; else `undefined`);
  - `modelInTier` (highest probability, first on a tie; without probabilities the answered model only when it is in the used tier);
  - `effortAtCreation` (`effortScore` + `effortLevel` without `current`).

  Extend `DecisionRecord` with `tier?: SessionTierBlock` and `answeredBy?: string`. Run: PASS, then `bun run typecheck`.
- [ ] **Step 6:** Run `bun test packages/decider-system-one/src/domain tests/repo/decider-system-one-guard.test.ts`. Expected: PASS. Commit `feat(decider-system-one): tier score, tier parameters and session choice`.

---

## Task 5: Store tier parameters and session records — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Normal
**Blocked by:** Task 4

**Files:**
- Modify: `packages/decider-system-one/src/store/migrations.ts`, `schema.ts`, `rows.ts`, `parse-stored.ts`, `sqlite-store.ts`, `server/ports.ts`, `fakes/memory-store.ts`, `testing/store-contract.ts`
- Test: `store/migrations.test.ts`, `store/sqlite-store.test.ts`, `fakes/memory-store.test.ts` (both run the store contract)

**Interfaces:**
- Consumes: `TierParameters`, `TIER_SEED`, `validateTierParameters`, `SessionTierBlock` (Task 4).
- Produces: `DeciderStore.getTierParameters` / `saveTierParameters`.

- [ ] **Step 1:** Extend `store-contract.ts` with:
  - seeded tier rows equal `TIER_SEED`;
  - seeding twice keeps an edited `broadMax` 1.7;
  - saving out-of-order cuts gives `invalid-parameters` and leaves the values unchanged;
  - a session record with a full `tier` block and `answeredBy` round-trips;
  - a record without `tier` reads with no `tier`.

  Add a migration test that the new table and column exist after the migration.
- [ ] **Step 2:** Run `bun test packages/decider-system-one/src/store packages/decider-system-one/src/fakes`. Expected: FAIL.
- [ ] **Step 3:** Add migration `202612200000_deciders_tier_params` (see Contracts: table, `tier` and `answered_by` columns), the row types, `answered_by` in `rows.ts`, and valibot parsing of the `tier` JSON in `parse-stored.ts`. In both stores, add get/save/seed with NULL ↔ absent.
- [ ] **Step 4:** Run the same command. Expected: PASS.
- [ ] **Step 5:** Commit `feat(decider-system-one): store tier parameters and session tier records`.

---

## Task 6: Session decision service — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4, 6.5
**Difficulty:** Hard
**Blocked by:** Task 5

**Files:**
- Create: `packages/decider-system-one/src/server/session-decision.ts` (thin orchestration), `server/session-record.ts` (draft builders, as `effort-record.ts`), `session-decision.test.ts`
- Modify: `domain/wire.ts`, `domain/wire.test.ts`, `server/requests.ts`, `server/types.ts`, `server/decisions.ts`, `server/decider-list.ts`, `server/decision-events.ts`, `server/index.ts`, `testing/service-kit.ts` (rules helpers return `Result`)
- Migrate to the `Result`-returning rules thunk and the `SessionChoice` result: `server/decisions.test.ts`, `server/start.test.ts`, `server/tracing.test.ts`, `server/decider-list.e2e.test.ts`, `server/decision-events.test.ts`, and the caller `packages/session-pool/src/server/launch-decision.ts` (the thunk becomes `() => rules` until Task 7)

**Interfaces:**
- Consumes: `chooseSession`, `TierParameters`, the store methods (Tasks 4–5), and `orRules`.
- Produces: `SessionChoice`, the new `DeciderList.decideSession` signature, `DecisionContext.allowTierDown` (optional).

- [ ] **Step 1:** In `wire.test.ts`, add `"three questions are asked"` (frontier off: tier options `basic`, `broad`, `deep`; one model option per candidate; offered efforts) and `"probabilities are read from the answer"` (`modelProbabilities` in candidate order). Run: FAIL. Then implement in `sessionWire` / `sessionFrom`: a missing `tier` answer is allowed; a missing `model` or `effort` answer is invalid. Run: PASS.
- [ ] **Step 2:** Write `session-decision.test.ts` with the service kit (scripted transport, memory store), one test per scenario:
  - `decider-system-one` › "Valid answer is final" (all 6) and "Recorded decisions and events": session cases plus "event without a tier move";
  - tier-scoring › "Empty tier on the decider path": the thunk is called once, the record has `answeredBy`;
  - "Visible tier change" (both): event `tier` plus a `warn` log on the fake logger;
  - "Session decision record";
  - "No candidate result" (both): error `no-candidate`, one record;
  - "Unoffered tier is invalid": next entry asked;
  - "Seed cut points" at service level: reads the stored params, so an edited `broadMax` changes the tier.
- [ ] **Step 3:** Run `bun test packages/decider-system-one/src/server`. Expected: FAIL.
- [ ] **Step 4:** Implement `createSessionDecision({ store, ask, recorder, tracer, logger })` under span `deciders.session`:
  - load or seed the effort and tier params as `effort-decision.ts` does; on `undefined`, return `store-failed`;
  - walk the entries;
  - map an `invalid` choice to a failed entry by doing the choice inside the per-entry check, so the walk moves on;
  - map `empty-tier` to `orRules(err(domainError("empty-tier", …)), rules)`;
  - map a rules `no-candidate` to a recorded draft plus error `no-candidate`;
  - build the draft with the `tier` block.

  In `decision-events.ts`, add two small functions, `tierMove(record)` (payload `tier` when `used` differs from `requested`) and the `warn("tier moved down", { requested, used, kind })` log. Remove `session` from `createDecisions`. `sessionRequestFor` sets `offeredTiers: offeredTiersFor(req.frontierAllowed)`; `allowTierDown` is read as `ctx.allowTierDown ?? false`. The per-entry check (answer → `chooseSession`) is a pure domain function called inside the `ask` callback, returning `invalid-answer` for `kind: "invalid"`.
- [ ] **Step 5:** Run `bun test packages/decider-system-one packages/session-pool tests/repo/decider-system-one-guard.test.ts` and `bun run typecheck`. Expected: PASS, including the migrated `decider-list.e2e.test.ts` and `tracing.test.ts`.
- [ ] **Step 6:** Commit `feat(decider-system-one): decide sessions from tier and effort probabilities`.

---

## Task 7: Session pool and composition pass allowTierDown — implements 7

**Covers:** 7.1, 7.2, 7.3
**Difficulty:** Normal
**Blocked by:** Task 3, Task 6

**Files:**
- Modify: `packages/session-pool/src/server/deps.ts` (settings port, optional `sessionRules` seam), `launch-decision.ts`, `packages/session-pool/src/testing/testbed.ts`, `apps/web/src/lib/server/composition/wire-sessions.ts`
- Test: `packages/session-pool/src/server/launch.test.ts`, `tests/web/composition/wire.test.ts` (settings adapter)

**Interfaces:**
- Consumes: `ProjectSettings.allowTierDown` (Task 3); `SessionChoice`, the new `decideSession` signature and `DecisionContext` fields (Task 6); `SessionRulesInput.allowTierDown` (Task 2).

- [ ] **Step 1:** Make the testbed project settings overridable per test (`mode`, `frontier`, `allowTierDown`), then add tests in `launch.test.ts`:
  - `"empty tier keeps the session pending"`: a scout launch (knowledge score 0.5 → `basic` in `standard` seed) on a project with `allowTierDown` off; the scripted answer's tier probabilities give `deep` (e.g. 0/0/1); only `broad` candidates exist, so the rules find none in `basic` either. Expect the session `pending` and one recorded decision with error `no-candidate`.
  - `"tier down setting reaches the decision"`, two assertions with `allowTierDown` on: (a) decider path — the answer's tier is empty and a lower tier has a candidate, so the session is created on that candidate and the recorded decision has rule `tier-down`; (b) rules path — every entry fails, and a recording `sessionRules` seam captures input with `allowTierDown: true`.
  - Update the existing session-pool tests to the new request shape.
- [ ] **Step 2:** Run `bun test packages/session-pool`. Expected: FAIL.
- [ ] **Step 3:** Changes in `launch-decision.ts`:
  - pass `allowTierDown` in `DecisionContext`;
  - set `offeredTiers` on the request;
  - make the rules thunk `() => decideSessionByRules({ …, allowTierDown })`;
  - when `decided` is an error with code `no-candidate`, return `undefined` (pending);
  - on another error, compute the rules once and use them when `ok`, else pending.

  Remove the eager pre-check of the rules. Call rules through `deps.sessionRules ?? decideSessionByRules`. Return `allowTierDown` from the settings adapter in `wire-sessions.ts`, falling back to `false` in the defaults branch.
- [ ] **Step 4:** Add a test that the rules are not computed when the answer decides: a counting `sessionRules` seam in the testbed asserts 0 calls. Run `bun test packages/session-pool`. Expected: PASS.
- [ ] **Step 5:** Run `bun run check`. Expected: every step passes (typecheck, lint, format, test, build).
- [ ] **Step 6:** Commit `feat(session-pool): pass allowTierDown and decide rules lazily`.

---

## Scenario → test

**decider-tier-scoring**
- Frontier off / Frontier on (offered tiers) → `wire.test.ts` "three questions are asked" and a frontier-on variant
- Unoffered tier is invalid → `session-decision.test.ts` "unoffered tier is invalid"; `validate.test.ts`
- Score from probabilities / Probabilities are renormalised / All zero probabilities → `tier-score.test.ts`
- Seed cut points in standard mode / Score at a cut goes to the lower tier / Score at frontierMin is frontier / Frontier off (tier) / Edited cut point changes the tier → `session-choice.test.ts`; edited cut point also in `session-decision.test.ts`
- Answered tier without probabilities / Zero probabilities and no tier → `session-choice.test.ts`
- Seed values / Seeding twice keeps edits / Cuts out of order are refused → `tier-params.test.ts`, `store-contract.ts`
- Highest probability inside the tier / Tie goes to the first given / Answered model outside the tier without probabilities / Answered model in the lower tier after a move / Reviewer has no restriction by default → `session-choice.test.ts`
- Tier down off calls the rules / Tier down on moves to the nearest lower tier / Never upward → `session-choice.test.ts` and `session-decision.test.ts`
- Tier move is visible / Rules tier differs from the requested tier → `session-decision.test.ts`, `decision-events.test.ts`
- Model-only answer is accepted / Model-only answer with an unoffered model / Answer without an effort → `session-choice.test.ts`, `wire.test.ts`
- Same mapping as a re-decision / Edited effort cut point is used at creation / Effort without probabilities → `session-choice.test.ts`
- Record keeps the tuning data → `session-decision.test.ts`, `store-contract.ts`
- Empty tier with no rules candidate / Every entry failed and no rules candidate → `session-decision.test.ts`

**decider-system-one (modified)**
- Timeout falls through / All entries fail / No entry enabled / Unoffered model is rejected / Unoffered effort is rejected / No rule after a valid answer → `session-decision.test.ts`
- Offered efforts end at xhigh / Candidates pass through unchanged → existing `requests`/`decisions` tests moved to `session-decision.test.ts`
- Three questions are asked / Probabilities are read from the answer → `wire.test.ts`
- Effort level scenarios (7 existing) → `effort-level.test.ts` (unchanged); Session decision has no margin → `effort-level.test.ts`
- Decision recorded and published / Rules decision is published / Effort record keeps the data / Failing bus does not fail the decision / Event without a tier move → `decision-events.test.ts`, `session-decision.test.ts`

**decider-rules (modified)**
- Best fit in the cut tier / Tier moves down, never to frontier / No move with tier down off / Empty tier with tier down off / Cut gives frontier / Only frontier candidates outside a frontier cut / Tier moves up when nothing below fits / Nothing reaches the threshold → `choose-model.test.ts`
- Reviewer avoids… (4) / Frontier is not a move target → `choose-model.test.ts`
- Risk floor / Fallback move raises effort / Never max / Risk floor that changes nothing → `effort.test.ts`
- Decision is complete and repeatable / Tier move is reported → `session.test.ts`
- Decider answered / Decider failed / Empty tier → `fallback.test.ts`

**domain-contracts (modified)**
- Catalog scenarios (8 existing) → `catalog.test.ts` (unchanged); Decider event with a tier move → `catalog.test.ts`
- Decider decisions (6 existing) → existing decider port tests; Session answer carries probabilities / Fake returns the session probabilities → `validate.test.ts`, fake test
- Answer validation (6 existing) → `validate.test.ts`; Invalid session probabilities are invalid → `validate.test.ts`

**project-settings (modified)**
- Defaults match / Tier down can be turned on / Non-boolean tier down is refused → `validate-settings.test.ts`, `project-settings.test.ts`
- Settings round-trip / Corrupt stored settings / Fake and SQLite alike → `repository-contract.ts`; Settings stored before the setting existed → SQLite repository test

**session-pool (modified)**
- Decider picks the model / Decision is linked / Every decider fails / No candidate keeps pending / Effort is clamped → `launch.test.ts` (existing, updated)
- Empty tier keeps the session pending / Tier down setting reaches the decision → `launch.test.ts`
