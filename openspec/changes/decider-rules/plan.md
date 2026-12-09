# Decider Rules Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/decider-rules/spec.md` and `design.md`.

**Goal:** Ship `@livespec/decider` with the pure rules fallback. It covers work profiles, `fit`, the knowledge score with cut points, the model and effort choice, build mode, fix-loop steps and the `orRules` caller helper.

**Architecture:** One new workspace package `packages/decider`. It holds pure modules under `src/rules/` and the helper `src/fallback.ts`, all re-exported from `src/index.ts`, and depends only on `@livespec/contracts`. A repository guard keeps the package pure.

**Tech Stack:** Bun 1.4 (`bun:test`), TypeScript strict, `@livespec/contracts` types (`TagNeed`, `NEED_WEIGHTS`, `ModelCandidate`, `ModelRef`, `sameModel`, `Result`, `ok`, `err`, `domainError`, `EFFORTS`, `MODEL_TIERS`).

## Global Constraints

- Bun only (`bun`, `bunx`). The package has no third-party dependency. `@livespec/contracts` is `workspace:*`.
- Code, comments, docs and commits are in English. Follow TDD: write the failing test first. Apply the `coding-standards` and `ddd-standards` skills.
- Every `package.json` has `"license": "SEE LICENSE IN LICENSE.md"`.
- Purity: in `packages/decider/src`, tests excluded, only `@livespec/contracts` and relative imports are allowed. The code must not use `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.` or `process.`.
- Constants:
  - `FIT_THRESHOLD = 0.6`, `WINDOW_SIZE = 200`, `WINDOW_MIN = 100`.
  - Rounding: `fit` and the knowledge score are rounded to 3 decimals.
  - `MODE_TARGETS` (percent, basic/broad/deep, frontier cap): `budget` 50/40/10 cap 0; `standard` 20/53/26 cap 1; `premium` 0/50/47 cap 3.
  - `SEED_CUTPOINTS`: `budget` {1.36, 1.868, Infinity}; `standard` {1.045, 1.636, 2.055}; `premium` {-Infinity, 1.36, 1.984}.
- The rules never output `low`, or `max` outside fix round 5, except through the clamp to the model's offered efforts.
- `bun run check` passes at the end.

## Review Focus

1. **Every candidate is below the threshold and the implementer's model is the best one.** A verifier must still avoid it and take the other model with `below-threshold`. This is pinned in Task 7: "verifier avoids implementer below threshold".
2. **The candidate list holds only `frontier` models while the cut is not `frontier`.** The result is `no-candidate`, never a silent frontier launch. Pinned in Task 7: "only frontier outside a frontier cut".
3. **A model's offered efforts are empty (`[]`) or absent.** The effort stays unclamped and `clamped` is false. Pinned in Task 8: "empty efforts leave effort unchanged".
4. **The window has exactly 100 scores, or more than 200.** Exactly 100 uses the window. More than 200 uses only the last 200. Pinned in Task 3: "window of exactly 100 is used" and "only the latest 200 count".
5. **`fixRound` 4 without `previousTier`.** The decision falls back to the normal cut path and does not throw. Pinned in Task 9: "round four without previous tier uses the cut".

---

## Contracts

All entries are new, `public` (exported from `@livespec/decider`), and immutable (`readonly` fields and arrays).

| Name | new / modified | Shape | public |
|---|---|---|---|
| `Work` | new | `ShapingWork \| MainWork \| ScoutWork \| ImplementerWork \| ReviewerWork \| VerifierWork` | yes |
| `ShapingWork` | new | `{ kind: 'shaping'; sourceTags?: readonly Scored[]; risky?: boolean }` | yes |
| `MainWork` | new | `{ kind: 'main'; phase: PhaseKind; areas: readonly Scored[]; ui: boolean; risky?: boolean }` | yes |
| `ScoutWork` | new | `{ kind: 'scout'; risky?: boolean }` | yes |
| `ImplementerWork` | new | `{ kind: 'implementer'; difficulty: Difficulty; tags: readonly Scored[]; files: readonly string[]; fixRound: number; previousTier?: ModelTier; risky?: boolean }`. `fixRound` 0 is the first attempt; `previousTier` is the tier the implementer used in rounds 1–3 | yes |
| `ReviewerPersona` | new | `'security' \| 'ui'` | yes |
| `ReviewerWork` | new | `{ kind: 'reviewer'; persona?: ReviewerPersona; implementerModel?: ModelRef; risky?: boolean }` | yes |
| `VerifierWork` | new | `{ kind: 'verifier'; implementerModel?: ModelRef; risky?: boolean }` | yes |
| `inferUnitTags` | new | `(files: readonly string[]) => readonly CapabilityTag[]`: distinct tags in first-match order | yes |
| `workProfile` | new | `(work: Work) => readonly TagNeed[]` | yes |
| `FIT_THRESHOLD` | new | `0.6` | yes |
| `fit` | new | `(scores: Readonly<Partial<Record<Scored, number>>>, needs: readonly TagNeed[]) => number` | yes |
| `knowledgeScore` | new | `(work: Work) => number` | yes |
| `CutPoints` | new | `{ basicMax: number; broadMax: number; frontierMin: number }` | yes |
| `CutPointSource` | new | `'seed' \| 'window'` | yes |
| `MODE_TARGETS` | new | `Readonly<Record<ProjectMode, { basic: number; broad: number; deep: number; frontierCap: number }>>` | yes |
| `SEED_CUTPOINTS` | new | `Readonly<Record<ProjectMode, CutPoints>>` | yes |
| `WINDOW_SIZE`, `WINDOW_MIN` | new | `200`, `100` | yes |
| `cutPointsFor` | new | `(scores: readonly number[], mode: ProjectMode, frontierAllowed: boolean) => { cutPoints: CutPoints; source: CutPointSource }` | yes |
| `tierOf` | new | `(score: number, cutPoints: CutPoints) => ModelTier` | yes |
| `RuleCandidate` | new | `ModelCandidate & { readonly efforts?: readonly Effort[] }` | yes |
| `ModelRule` | new (in `rules/candidate.ts`, Task 4) | `'cut' \| 'frontier' \| 'fallback' \| 'below-threshold' \| 'fix-round-four'` | yes |
| `ModelChoice` | new | `{ candidate: RuleCandidate; fit: number; rule: ModelRule }` | yes |
| `chooseModel` | new | `(input: { candidates: readonly RuleCandidate[]; needs: readonly TagNeed[]; tier: ModelTier; avoid?: ModelRef }) => Result<ModelChoice, DomainError<'no-candidate'>>` | yes |
| `chooseRoundFour` | new | `(offer: RoundFourOffer, needs: readonly TagNeed[]) => Result<ModelChoice, DomainError<'no-candidate'>>` | yes |
| `EffortRule` | new | `'work' \| 'risk-floor' \| 'fallback-move' \| 'clamp'` | yes |
| `workEffort` | new | `(work: Work) => Effort` | yes |
| `decideEffort` | new | `(input: { work: Work; modelRule: ModelRule; offered?: readonly Effort[] }) => { effort: Effort; rule: EffortRule; clamped: boolean }` | yes |
| `SessionRulesInput` | new | `{ work: Work; candidates: readonly RuleCandidate[]; mode: ProjectMode; frontierAllowed: boolean; recentScores: readonly number[] }`. `recentScores` is oldest first | yes |
| `RulesSessionDecision` | new | `SessionDecision & { rule: ModelRule; effortRule: EffortRule; tier: ModelTier; fit: number; knowledgeScore: number; cutPoints: CutPointSource; clamped: boolean }`. `reason` starts with `rules:` | yes |
| `decideSessionByRules` | new | `(input: SessionRulesInput) => Result<RulesSessionDecision, DomainError<'no-candidate'>>` | yes |
| `BUILD_MODE_SETTINGS`, `BuildModeSetting` | new | `['auto', 'inline', 'subagent'] as const` and its element type | yes |
| `BuildModeRule` | new | `'unit-override' \| 'change-setting' \| 'retry' \| 'unit-count' \| 'difficulty' \| 'context' \| 'main-fit' \| 'inline'` | yes |
| `decideBuildMode` | new | `(input: { setting: BuildModeSetting; unitOverride?: BuildMode; unitCount: number; difficulty: Difficulty; mainContextUsage: number; mainFit: number; fixRound: number }) => { buildMode: BuildMode; rule: BuildModeRule }` | yes |
| `FixLoopStep` | new | `{ kind: 'resume-implementer' } \| { kind: 'fresh-implementer' } \| { kind: 'resume-round-four'; effort: 'max' } \| { kind: 'stuck' }` | yes |
| `fixLoopStep` | new | `(fixRound: number) => FixLoopStep`. Throws `RangeError` when the round is below 1 or not an integer | yes |
| `RoundFourOffer` | new | `{ candidates: readonly RuleCandidate[]; efforts: readonly Effort[] }` | yes |
| `roundFourOffer` | new | `(candidates: readonly RuleCandidate[], implementerTier: ModelTier, frontierAllowed: boolean) => RoundFourOffer` | yes |
| `ChooseModelInput`, `BuildModeInput` | new (added in apply, final review) | the named parameter types of `chooseModel` and `decideBuildMode`, unchanged shapes as above; exported so callers need not use `Parameters<>` | yes |
| `RuleOutcome` | new | `<T, R> = { source: 'decider'; value: T } \| { source: 'rules'; value: R }` | yes |
| `orRules` | new | `<T, R>(answer: Result<T, DomainError<string>>, rules: () => R) => RuleOutcome<T, R>` | yes |

Tier order everywhere: `MODEL_TIERS` (`basic` < `broad` < `deep` < `frontier`).

---

## Task 1: Package scaffold and purity guard — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Create: `packages/decider/package.json`, `packages/decider/src/index.ts` (empty export placeholder `export {};`)
- Modify: `package.json` (root `devDependencies`: `"@livespec/decider": "workspace:*"`, keep alphabetical order), `bun.lock` (via `bun install`)
- Create: `tests/repo/decider-guard.test.ts`

**Interfaces:**
- Produces: `findDeciderViolations(files: { path: string; text: string }[]): string[]`, local to the test file.

- [ ] **Step 1:** Write `tests/repo/decider-guard.test.ts`, modelled on `tests/repo/model-pools-guard.test.ts` and using `stripComments` from `./helpers.ts`. The scope is `packages/decider/src/**/*.ts`, `.test.ts` excluded. The allowed imports are `@livespec/contracts` and paths starting with `./` or `../`. The impure list is the model-pools `IMPURE` list. Tests:
  - "invariant holds on the repository": more than 0 files and `[]` violations
  - "a foreign import is reported": `import { sql } from "kysely";` → reported
  - "an impure call is reported": `export const t = Date.now();` → reported
  - "comments are ignored": `// process. and Date.now()` → `[]`
  - "tests may use anything": a `.test.ts` file with `Date.now(); process.env;` → `[]`
- [ ] **Step 2:** Run `bun test tests/repo/decider-guard.test.ts`. Expected: FAIL (no files under `packages/decider/src`).
- [ ] **Step 3:** Create `packages/decider/package.json` with `name` `@livespec/decider`, `private: true`, the license string, `type: module`, `exports: { ".": "./src/index.ts" }` and `dependencies: { "@livespec/contracts": "workspace:*" }`. Create `src/index.ts`. Add the root devDependency and run `bun install`.
- [ ] **Step 4:** Run `bun test tests/repo` (the guard, `workspace`, `license` and `versions` tests). Expected: PASS.
- [ ] **Step 5:** Commit `feat(decider): scaffold @livespec/decider with a purity guard`.

---

## Task 2: Work types, profiles, file inference and fit — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `packages/decider/src/rules/work.ts`, `profile.ts`, `profile.test.ts`, `fit.ts`, `fit.test.ts`

**Interfaces:**
- Produces: `Work` and its variants, `ReviewerPersona`, `inferUnitTags`, `workProfile`, `FIT_THRESHOLD`, `fit` (see Contracts).

- [ ] **Step 1:** Write `profile.test.ts`.
  - "inference table": one `test.each` over the 8 rows of the spec's inference table, plus `inferUnitTags(['a.svelte','b.css'])` → `['frontend']` (distinct).
  - "profile table": `test.each` per kind, asserting the exact `TagNeed[]`:
    - shaping without sources → core `investigation`, `specification`, `verification`, `writing`; useful `long-context`
    - scout → core `investigation`; useful `speed`
    - verifier → core `verification`
    - reviewer without persona → core `code-review`
  - Spec scenarios:
    - "implementer profile from the unit": tags `['backend']`, files `['src/app.svelte','db/migrations/001.sql']`, `fixRound` 0 → core `backend`, `frontend`, `data`, `testing`
    - "retry adds debugging": `fixRound` 1 → core `debugging` appended
    - "main session of a UI change": `areas` `['frontend']`, `ui` true → core `specification`, `planning`, `writing`, `investigation`, `frontend`; useful `long-context`, `ui-design`
    - "security reviewer" → core `code-review`, `security-review`
    - "UI reviewer" → core `code-review`, `ui-design`
    - "duplicate tag keeps the highest weight": shaping with `sourceTags` `['investigation','data']` → `investigation` once as core in position 1, `data` useful
- [ ] **Step 2:** Write `fit.test.ts`:
  - "weighted fit": core `backend` + useful `speed`, scores 0.9 / 0.3 → `0.7`
  - "missing score counts as zero": → `0.4`
  - "fit is rounded to 3 decimals": core `backend`, `frontend`, `data`, `backend` = 1 → `0.333`
  - "empty profile" → `0`
- [ ] **Step 3:** Run `bun test packages/decider/src/rules`. Expected: FAIL (modules missing).
- [ ] **Step 4:** Implement `work.ts` (types only), then `profile.ts` and `fit.ts`.
  - `workProfile` builds core needs first, then useful ones, and merges duplicates by first position, upgrading to `core`.
  - Implementer core order: unit tags, inferred tags, `testing`, then `debugging` when `fixRound ≥ 1`.
  - `fit` rounds with `Math.round(x * 1000) / 1000`.
- [ ] **Step 5:** Run `bun test packages/decider`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(decider): work profiles, file tag inference and fit`.

---

## Task 3: Knowledge score, cut points and tier — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:**
- Create: `packages/decider/src/rules/knowledge.ts`, `knowledge.test.ts`, `cutpoints.ts`, `cutpoints.test.ts`

**Interfaces:**
- Consumes: `Work`, `workProfile` (Task 2).
- Produces: `knowledgeScore`, `CutPoints`, `CutPointSource`, `MODE_TARGETS`, `SEED_CUTPOINTS`, `WINDOW_SIZE`, `WINDOW_MIN`, `cutPointsFor`, `tierOf`.

- [ ] **Step 1:** Write `knowledge.test.ts`:
  - "scores by work": scout 0.5, low unit 0.8, medium unit 1.3, reviewer 1.3, high unit 1.8, main 1.8; also verifier 0.5 and shaping 1.8
  - "specialist depth": high unit tagged `data` → 2.0
  - "security reviewer depth": persona `security` → 1.5
  - "risk and retries do not move the score": medium unit, `risky` true, `fixRound` 2 → 1.3
- [ ] **Step 2:** Write `cutpoints.test.ts`. Use a helper `window(...[count, score])` that builds the score arrays.
  - "seed below 100 scores": 99 scores in `standard` → `SEED_CUTPOINTS.standard`, source `seed`
  - "seed in standard mode": `tierOf` 0.8 → `basic`, 1.3 → `broad`, 1.8 → `deep`
  - "seed in budget and premium modes" (switch on): budget 1.3 → `basic`, 2.0 → `deep`; premium 0.5 → `broad`, 2.0 → `frontier`
  - "frontier switch off": premium, switch off, 2.5 → `deep`
  - "positions in a window of 200": scores `1..200` divided by 100 in `standard` → `basicMax` 0.40, `broadMax` 1.46
  - "window cut points send ties to the lower tier": 100×1.0, 60×1.5, 40×2.0 in `standard` → source `window`; 1.0 `basic`, 1.5 `broad`, 2.0 `deep`
  - "window frontier cap": premium, switch on, 100×1.0, 94×1.5, 6×2.5 → 2.5 `frontier`, 1.5 `deep`, 1.0 `broad`
  - "only the latest 200 count": 100×0.1 followed by the ties window → the same cut points as the ties case
  - "window of exactly 100 is used": 100 scores → source `window`
- [ ] **Step 3:** Run `bun test packages/decider/src/rules`. Expected: FAIL.
- [ ] **Step 4:** Implement `knowledgeScore`, using the base per spec table plus 0.2 when `workProfile(work)` has a core `security-review` or `data`, rounded to 3 decimals.
- [ ] **Step 5:** Implement `cutpoints.ts` by porting `quantileAt`, `frontierCut` and `cutPoints` from pi-jev-pilot `src/policy/worker/cutpoints.ts`:
  - `basicMax = -Infinity` when the basic share is 0
  - `frontierMin = Infinity` when the cap limit is 0 or no score fits
  - `cutPointsFor` takes `scores.slice(-WINDOW_SIZE)`, uses the seed below `WINDOW_MIN`, then forces `frontierMin = Infinity` when `!frontierAllowed`
  - `tierOf` checks in this order: `frontier` at `score ≥ frontierMin`, `basic` at `≤ basicMax`, `broad` at `≤ broadMax`, else `deep`
- [ ] **Step 6:** Run `bun test packages/decider`. Expected: PASS.
- [ ] **Step 7:** Commit `feat(decider): knowledge score and per-mode cut points`.

---

## Task 4: Fix-loop steps and round-four offer — implements 4

**Covers:** 4.1, 4.2
**Difficulty:** Easy
**Blocked by:** Task 1

**Files:**
- Create: `packages/decider/src/rules/candidate.ts` (`RuleCandidate`, `ModelRule` and `ModelChoice` types), `fix-loop.ts`, `fix-loop.test.ts`

**Interfaces:**
- Produces: `RuleCandidate`, `ModelRule`, `ModelChoice`, `FixLoopStep`, `fixLoopStep`, `RoundFourOffer`, `roundFourOffer`.

- [ ] **Step 1:** Write `fix-loop.test.ts`:
  - "steps by round": `test.each` 1 → resume-implementer, 3 → resume-implementer, 4 → fresh-implementer, 5 → `{ kind: 'resume-round-four', effort: 'max' }`, 6 → stuck
  - "invalid round": 0 and 1.5 throw `RangeError`
  - "round four goes to a higher tier": implementer `broad`, candidates basic/broad/deep/deep → the two deep candidates and efforts `['low','medium','high','xhigh']`
  - "round four at the highest allowed tier": implementer `deep`, switch off, candidates broad/deep/frontier → `[deep]`, efforts `['xhigh']`
  - "no frontier model with the switch on": implementer `deep`, switch on, candidates broad/deep → `[deep]`, `['xhigh']`
  - "empty candidates" → `{ candidates: [], efforts: ['xhigh'] }`
- [ ] **Step 2:** Run the test. Expected: FAIL.
- [ ] **Step 3:** Implement as in design D11. Drop `frontier` when the switch is off. Keep the candidates above the implementer's tier rank. If there are none, keep the candidates of the highest tier present with `['xhigh']`.
- [ ] **Step 4:** Run `bun test packages/decider`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(decider): fix-loop steps and round-four offer`.

---

## Task 5: Build mode — implements 5

**Covers:** 5.1
**Difficulty:** Easy
**Blocked by:** Task 2

The tasks list has this group blocked by 2 because `mainFit` comes from `fit`. That dependency is kept, even though the function only takes a number.

**Files:**
- Create: `packages/decider/src/rules/build-mode.ts`, `build-mode.test.ts`

**Interfaces:**
- Produces: `BUILD_MODE_SETTINGS`, `BuildModeSetting`, `BuildModeRule`, `decideBuildMode`.

- [ ] **Step 1:** Write "build mode table", a `test.each` over the 8 rows of the spec scenario, asserting `{ buildMode, rule }`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement `decideBuildMode` with the first match in design D10 order. Compare with `>= 3`, `!== 'low'`, `>= 0.6` and `< FIT_THRESHOLD`.
- [ ] **Step 4:** Run `bun test packages/decider`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(decider): build mode rules per unit`.

---

## Task 6: Caller contract helper — implements 6

**Covers:** 6.1
**Difficulty:** Easy
**Blocked by:** Task 1

**Files:**
- Create: `packages/decider/src/fallback.ts`, `fallback.test.ts`

**Interfaces:**
- Produces: `RuleOutcome`, `orRules`.

- [ ] **Step 1:** Write `fallback.test.ts`, using `mock()` from `bun:test` as the rules spy:
  - "decider answered": `ok({ x: 1 })` → `{ source: 'decider', value: { x: 1 } }`, and the spy is called 0 times
  - "decider failed": `err(domainError('timeout', 't'))` → `{ source: 'rules', value: <spy return> }`, and the spy is called once
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement `orRules`.
- [ ] **Step 4:** Run `bun test packages/decider`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(decider): orRules caller contract`.

---

## Task 7: Model choice — implements 7

**Covers:** 7.1, 7.2
**Difficulty:** Normal
**Blocked by:** Task 2, Task 4

**Files:**
- Create: `packages/decider/src/rules/choose-model.ts`, `choose-model.test.ts`

**Interfaces:**
- Consumes: `fit`, `FIT_THRESHOLD` (Task 2); `RuleCandidate`, `ModelRule`, `ModelChoice`, `RoundFourOffer` (Task 4).
- Produces: `chooseModel`, `chooseRoundFour`.

- [ ] **Step 1:** Write `choose-model.test.ts`. Use a helper `cand(id, tier, backendScore, cost?)` and needs `[core backend]`.
  - "best fit in the cut tier": broad 0.7 and broad 0.9, tier `broad` → the 0.9 candidate, rule `cut`
  - "cheaper peer on equal fit": costs 6 and 3 → cost 3
  - "given order breaks a full tie": no cost → the first one
  - "tier moves down, never to frontier": tier `deep`, deep 0.4, frontier 0.9, broad 0.7 → broad, rule `fallback`
  - "tier moves up when nothing below fits": tier `basic`, only deep 0.8 usable → deep, rule `fallback`
  - "nothing reaches the threshold": all below 0.6 → the best in tier order, rule `below-threshold`
  - "cut gives frontier": tier `frontier`, frontier 0.8 → rule `frontier`
  - "frontier is not a move target": tier `deep`, frontier 0.9 and broad 0.4 → broad, rule `below-threshold`
  - "only frontier outside a frontier cut": tier `broad`, only frontier candidates → error `no-candidate`
  - "reviewer avoids the implementer's model": `avoid` is the best one, another usable exists → the other
  - "verifier avoids implementer below threshold": avoid has fit 0.9, the other 0.4 → the other, rule `below-threshold`
  - "reviewer keeps the only model": a single candidate equal to `avoid` → chosen
  - "no candidate": `[]` → `no-candidate`
  - "round four by rules": `chooseRoundFour` over the offer {deep 0.7, deep 0.9} → deep 0.9, rule `fix-round-four`; over {deep 0.4, frontier 0.5} (none usable) → frontier 0.5, the best of the whole offer; an empty offer → `no-candidate`
- [ ] **Step 2:** Run `bun test packages/decider/src/rules/choose-model.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `chooseModel` per design D7.
  - Filter `avoid` with `sameModel` when other candidates remain.
  - Tier walk: the cut tier, then lower tiers nearest first, then higher tiers nearest first, excluding `frontier` except as the cut tier.
  - First pass usable only; second pass ignoring the threshold (`below-threshold`).
  - Rank by `fit` descending, then cost ascending with a missing cost last, then the given order.
  - `chooseRoundFour`: in the offer, take the lowest tier with a usable candidate, else the best of the whole offer.
- [ ] **Step 4:** Run `bun test packages/decider`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(decider): model choice by rules`.

---

## Task 8: Effort — implements 8

**Covers:** 8.1
**Difficulty:** Normal
**Blocked by:** Task 2, Task 4

**Files:**
- Create: `packages/decider/src/rules/effort.ts`, `effort.test.ts`

**Interfaces:**
- Consumes: `Work` (Task 2); `ModelRule` (Task 4).
- Produces: `EffortRule`, `workEffort`, `decideEffort`.

- [ ] **Step 1:** Write `effort.test.ts`:
  - "scout works with care": `high`, rule `work`
  - "efforts by work": `test.each` low unit → `medium`, medium → `high`, high → `xhigh`, main `plan` → `xhigh`, main `specify` → `xhigh`, main `ship` → `high`, main `build` → `high`, main `review` → `high`, shaping → `xhigh`, reviewer → `high`, verifier → `high`, implementer `fixRound` 1 → `xhigh`
  - "risk floor": low unit with `risky` → `high`, rule `risk-floor`
  - "risk floor that changes nothing": high unit with `risky` → `xhigh`, rule `work`
  - "fallback move raises effort": medium unit with `modelRule` `fallback` → `xhigh`, `fallback-move`; the same with `below-threshold`
  - "clamp to the model": high unit, offered `['low','medium','high']` → `high`, rule `clamp`, `clamped` true
  - "clamp up when nothing lower is offered": medium unit, offered `['xhigh','max']` → `xhigh`, rule `clamp`
  - "never max": for every work in the table with all efforts offered, the effort is not `max` and not `low`
  - "empty efforts leave effort unchanged": `offered` `[]` and `undefined` → unchanged, `clamped` false
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement `workEffort` and `decideEffort` per design D8. Order: risk floor, fallback move, cap at `xhigh`, then clamp (highest offered level ≤ target, else lowest > target). The rule is the last step that changed the value. Keep the work table as a per-kind lookup, not a nested conditional.
- [ ] **Step 4:** Run `bun test packages/decider`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(decider): effort by rules`.

---

## Task 9: Rules session decision and public API — implements 9

**Covers:** 9.1, 9.2
**Difficulty:** Normal
**Blocked by:** Task 3, Task 5, Task 6, Task 7, Task 8

Tasks 5 and 6 are blockers so that 9.2 (the index exports and `bun run check`) runs last.

**Files:**
- Create: `packages/decider/src/rules/session.ts`, `session.test.ts`
- Modify: `packages/decider/src/index.ts`

**Interfaces:**
- Consumes: `workProfile` (Task 2); `knowledgeScore`, `cutPointsFor`, `tierOf` (Task 3); `roundFourOffer` (Task 4); `chooseModel`, `chooseRoundFour` (Task 7); `decideEffort` (Task 8).
- Produces: `SessionRulesInput`, `RulesSessionDecision`, `decideSessionByRules`.

- [ ] **Step 1:** Write `session.test.ts`. Use a candidate set: basic, broad and deep candidates with `backend`/`testing` scores ≥ 0.7 and all efforts. `recentScores` is `[]` (seed), mode `standard`.
  - "medium unit routes to broad": tier `broad`, rule `cut`, effort `high`, `cutPoints` `seed`, `knowledgeScore` 1.3, `reason` starts with `rules:`
  - "decision is complete and repeatable": decide twice → `toEqual`, with every field of `RulesSessionDecision` present
  - "round four by rules": `fixRound` 4, `previousTier` `broad` → a deep candidate, rule `fix-round-four`, effort `xhigh`
  - "round four at the top keeps xhigh": `fixRound` 4, `previousTier` `deep`, switch off, deep candidate offering `low…max` → effort `xhigh` (from the offer's efforts)
  - "round four without previous tier uses the cut": `fixRound` 4 with no tier → rule `cut`
  - "reviewer avoids the implementer's model": reviewer with `implementerModel` equal to the best `broad` candidate and a second usable `broad` → the second
  - "window cut points": 100 scores all 1.3 → `cutPoints` `window`
  - "frontier cut": high unit tagged `data` (2.0), mode `premium`, switch on, a usable frontier candidate → rule `frontier`
  - "no candidate": `[]` → error `no-candidate`
- [ ] **Step 2:** Run `bun test packages/decider`. Expected: FAIL.
- [ ] **Step 3:** Implement `decideSessionByRules`:
  - Compute `needs = workProfile(work)` and `score = knowledgeScore(work)`.
  - Get `{cutPoints, source} = cutPointsFor(recentScores, mode, frontierAllowed)`.
  - Round 4 path (implementer, `fixRound === 4` and `previousTier` given): `offer = roundFourOffer(candidates, previousTier, frontierAllowed)`, then `chooseRoundFour(offer, needs)`. Pass to `decideEffort` as `offered` the offer's efforts intersected with the candidate's efforts when present.
  - Otherwise: `chooseModel({ candidates, needs, tier: tierOf(score, cutPoints), avoid })`, where `avoid` is `implementerModel` for a reviewer or verifier, then `decideEffort({ work, modelRule, offered: candidate.efforts })`.
  - `reason` is `rules: <rule> → <tier>, fit <fit>`.
- [ ] **Step 4:** Export the full public API from `packages/decider/src/index.ts`: every Contracts entry, plus `orRules` from `./fallback.ts`.
- [ ] **Step 5:** Run `bun run check`. Expected: typecheck, lint, format, tests and build all pass. If formatting fails, run `bun run format` first.
- [ ] **Step 6:** Commit `feat(decider): rules session decision for model and effort`.

---

## Scenario → test

- Rules stay pure → `tests/repo/decider-guard.test.ts` "invariant holds on the repository"
- Guard catches an impure call → `decider-guard.test.ts` "an impure call is reported"
- Profile table → `profile.test.ts` "profile table"
- Implementer profile from the unit → `profile.test.ts` "implementer profile from the unit"
- Retry adds debugging → `profile.test.ts` "retry adds debugging"
- Main session of a UI change → `profile.test.ts` "main session of a UI change"
- Security reviewer → `profile.test.ts` "security reviewer"
- UI reviewer → `profile.test.ts` "UI reviewer"
- Duplicate tag keeps the highest weight → `profile.test.ts` "duplicate tag keeps the highest weight"
- Inference table → `profile.test.ts` "inference table"
- Weighted fit → `fit.test.ts` "weighted fit"
- Missing score counts as zero → `fit.test.ts` "missing score counts as zero"
- Fit is rounded to 3 decimals → `fit.test.ts` "fit is rounded to 3 decimals"
- Empty profile → `fit.test.ts` "empty profile"
- Scores by work → `knowledge.test.ts` "scores by work"
- Specialist depth → `knowledge.test.ts` "specialist depth"
- Security reviewer depth → `knowledge.test.ts` "security reviewer depth"
- Risk and retries do not move the score → `knowledge.test.ts` "risk and retries do not move the score"
- Seed below 100 scores → `cutpoints.test.ts` "seed below 100 scores"
- Positions in a window of 200 → `cutpoints.test.ts` "positions in a window of 200"
- Seed in standard mode → `cutpoints.test.ts` "seed in standard mode"
- Seed in budget and premium modes → `cutpoints.test.ts` "seed in budget and premium modes"
- Frontier switch off → `cutpoints.test.ts` "frontier switch off"
- Window cut points send ties to the lower tier → `cutpoints.test.ts` "window cut points send ties to the lower tier"
- Window frontier cap → `cutpoints.test.ts` "window frontier cap"
- Only the latest 200 scores count → `cutpoints.test.ts` "only the latest 200 count"
- Best fit in the cut tier → `choose-model.test.ts` "best fit in the cut tier"
- Tier moves down, never to frontier → `choose-model.test.ts` "tier moves down, never to frontier"
- Cut gives frontier → `choose-model.test.ts` "cut gives frontier"
- Only frontier candidates outside a frontier cut → `choose-model.test.ts` "only frontier outside a frontier cut"
- Tier moves up when nothing below fits → `choose-model.test.ts` "tier moves up when nothing below fits"
- Nothing reaches the threshold → `choose-model.test.ts` "nothing reaches the threshold"
- Reviewer avoids the implementer's model → `choose-model.test.ts` "reviewer avoids the implementer's model"
- Verifier avoids the implementer's model even below the threshold → `choose-model.test.ts` "verifier avoids implementer below threshold"
- Reviewer keeps the only model → `choose-model.test.ts` "reviewer keeps the only model"
- No candidate → `choose-model.test.ts` "no candidate" and `session.test.ts` "no candidate"
- Frontier is not a move target → `choose-model.test.ts` "frontier is not a move target"
- Cheaper peer on equal fit → `choose-model.test.ts` "cheaper peer on equal fit"
- Given order breaks a full tie → `choose-model.test.ts` "given order breaks a full tie"
- Scout works with care → `effort.test.ts` "scout works with care"
- Efforts by work → `effort.test.ts` "efforts by work"
- Risk floor → `effort.test.ts` "risk floor"
- Fallback move raises effort → `effort.test.ts` "fallback move raises effort"
- Never max → `effort.test.ts` "never max"
- Risk floor that changes nothing → `effort.test.ts` "risk floor that changes nothing"
- Clamp up when nothing lower is offered → `effort.test.ts` "clamp up when nothing lower is offered"
- Clamp to the model → `effort.test.ts` "clamp to the model"
- Decision is complete and repeatable → `session.test.ts` "decision is complete and repeatable"
- Build mode table → `build-mode.test.ts` "build mode table"
- Steps by round → `fix-loop.test.ts` "steps by round"
- Invalid round → `fix-loop.test.ts` "invalid round"
- Round four goes to a higher tier → `fix-loop.test.ts` "round four goes to a higher tier" and `session.test.ts` "round four by rules"
- Round four at the highest allowed tier → `fix-loop.test.ts` "round four at the highest allowed tier"
- No frontier model with the switch on → `fix-loop.test.ts` "no frontier model with the switch on"
- Round four with no candidate → `choose-model.test.ts` "round four by rules" (empty offer)
- Decider answered → `fallback.test.ts` "decider answered"
- Decider failed → `fallback.test.ts` "decider failed"
