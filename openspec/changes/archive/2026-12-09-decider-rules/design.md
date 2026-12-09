## Context

- `@livespec/contracts` already defines `TagNeed`, `NEED_WEIGHTS` (`core` 1, `useful` 0.5), `ModelCandidate` (model, tier, scores, `costPerMTokens`), `EFFORTS`, `MODEL_TIERS`, `PROJECT_MODES`, `BUILD_MODES` (`inline`, `subagent`), `PhaseKind`, `Difficulty` and the `DeciderPort` request shapes.
- `@livespec/model-pools` lists eligible `ModelCandidate`s (enabled, free slot, tiered, frontier switch respected) and maps thinking levels to offered efforts.
- The rules receive these as inputs. They never read a pool or a store.
- The tier mechanics copy pi-jev-pilot: `src/policy/worker/cutpoints.ts` and `seed.ts`, ADR 0008/0010.
- Effort guidance comes from Anthropic's effort docs: lower effort means fewer tool calls and skipped verification.

## Goals / Non-Goals

**Goals:**
- Pure, table-tested functions for work profiles, `fit`, knowledge score, cut points, model choice, effort, build mode and fix-loop steps.
- A caller helper that makes "rules never run when a decider answered" structural.

**Non-Goals:**
- The decider list, strategies, answer validation, decision records and `decider.decided` events (#36).
- Storing the knowledge-score window. The caller keeps it; the rules return each launch's score so it can be recorded.
- Slots, concurrency, least-busy ordering (`model-pools`, `session-pool`).
- Effort changes inside a running session (#36, `session-pool`).
- Model scoring (#36).

## Decisions

### D1. One new pure package, `@livespec/decider`
- It lives in `packages/decider`. Its root entry exports only pure modules under `src/rules/`, plus `src/fallback.ts`. #36 adds its own modules to the same package later.
- Dependencies: `@livespec/contracts` only.
- A repository guard (`tests/repo/decider-guard.test.ts`, modelled on `model-pools-guard`) forbids:
  - any other import;
  - `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.` and `process.` in `src`.
- Rejected: putting the rules in `@livespec/model-pools`. That would mix pool state with decision policy, and #36 would depend on a stateful package.

### D2. Work is a discriminated union per worker session kind
`Work` is `ShapingWork | MainWork | ScoutWork | ImplementerWork | ReviewerWork | VerifierWork`, discriminated by `kind`, which is a `SessionRole` other than `orchestrator`. The orchestrator model is fixed per project in settings, so the type has no orchestrator case.

Each kind carries only the facts its rules read:
- main: phase, brief areas and whether the change is UI;
- implementer: unit difficulty, tags, files, `fixRound` and, from round 4, `previousTier` (the tier used in rounds 1–3);
- reviewer: persona and the implementer's model; verifier: the implementer's model.

Every kind has an optional `risky` flag.

### D3. Profiles (needs)
- `core` covers the kind's own capability tags, the implementation areas given by the brief or plan, the tags inferred from unit files, and `debugging` on a retry.
- `useful` covers traits (`long-context`, `speed`), `ui-design` in a UI change's main session, and the extra tags of a Shaping's sources.
- A duplicate tag keeps its highest weight. The output order is stable: first appearance.
- File inference is deliberately small:
  - `.svelte`, `.css`, `.scss`, `.tsx`, `.jsx`, `.html` → `frontend`
  - `.sql`, or a path segment `migrations` → `data`
  - `Dockerfile`, `.github/workflows/`, `.sh` → `infrastructure`
- The plan's tags stay the main source.

### D4. `fit` and threshold
- `fit = Σ NEED_WEIGHTS[w] × (score ?? 0) / Σ NEED_WEIGHTS[w]`, rounded to 3 decimals.
- A missing score counts as 0.
- An empty profile has `fit` 0.
- `FIT_THRESHOLD = 0.6`.

### D5. Knowledge score from the profile (approximates the knowledge-tier rubric)

| Work | Base |
|---|---|
| scout, verifier | 0.5 |
| implementer, difficulty low | 0.8 |
| implementer, difficulty medium; reviewer | 1.3 |
| implementer, difficulty high; main; Shaping | 1.8 |

- Add 0.2 when the core needs include `security-review` or `data` (specialist depth).
- Risk, effort, attempts and the fix round never change the score: tier measures knowledge only (ADR 0010).
- Calibration against the seed:
  - In `standard`: scout, verifier and low units → `basic`; medium units and reviewers → `broad`; high units, main and Shaping → `deep`. A specialist high unit (2.0) stays below `frontierMin` 2.055.
  - `budget` shifts each band one tier down.
  - `premium` sends medium work to `broad`, and specialist high work to `frontier` when the switch is on.

### D6. Cut points copy pi-jev-pilot exactly
- `MODE_TARGETS`, in percent:
  - `budget` 50/40/10, cap 0
  - `standard` 20/53/26, cap 1
  - `premium` 0/50/47, cap 3
- `WINDOW_SIZE = 200`: the rules use the last 200 entries of the scores they receive, oldest first. `WINDOW_MIN = 100`.
- `SEED_CUTPOINTS`:
  - `budget` 1.36 / 1.868 / ∞
  - `standard` 1.045 / 1.636 / 2.055
  - `premium` −∞ / 1.36 / 1.984
- The quantile and frontier-cap algorithm is the one in pi-jev-pilot `cutpoints.ts`.
- When the frontier switch is off, `frontierMin` is ∞ whatever the window says.
- Tier of a score:
  - `frontier` when `score ≥ frontierMin`;
  - else `basic` when `≤ basicMax`;
  - else `broad` when `≤ broadMax`;
  - else `deep`.
- Rejected: tier by mix deficit (brainstorm, Alternative A).

### D7. Model choice
1. Reviewer or verifier: drop the implementer's model when any other candidate remains, usable or not. Independence outweighs fit, and the move then counts as `below-threshold`.
2. Decide the tier (D6). The rule is `cut`, or `frontier` when the cut gave `frontier`.
3. Usable candidates are those with `fit ≥ 0.6`. Pick the best usable candidate in the decided tier.
4. If the decided tier has none, walk the tiers below it nearest first, then the tiers above it nearest first, skipping `frontier` in both walks. The rule is `fallback`.
5. If nothing is usable anywhere, repeat steps 3–4 ignoring the threshold. The rule is `below-threshold`.
   - Both walks skip `frontier`, so `frontier` is reachable only when the cut gives it (or in round 4). When only `frontier` candidates exist and the cut is not `frontier`, the result is `no-candidate`.
6. Ranking among peers: `fit` descending, then `costPerMTokens` ascending (missing cost last), then the caller's order. The caller orders candidates least busy first, so the rules need no load state.
7. If no candidate remains at all, return `no-candidate` as a `DomainError`.

### D8. Effort (care, not role size)

| Work | Base effort |
|---|---|
| scout, reviewer, verifier | `high` |
| Shaping | `xhigh` |
| main in `specify` or `plan` | `xhigh` |
| main in `build`, `review` or `ship` | `high` |
| implementer, difficulty low / medium / high | `medium` / `high` / `xhigh` |
| implementer with `fixRound ≥ 1` | `xhigh` |

The base effort then goes through these steps, in order:

1. `risky` raises it to at least `high`.
2. The model rules `fallback` and `below-threshold` raise it to `xhigh`.
3. It is capped at `xhigh`.
4. It is clamped to the chosen candidate's `efforts`, when present and non-empty: take the highest offered level at or below the target, else the lowest offered level above it. A clamp sets `clamped: true`.

The effort rule recorded is the last step that changed the value: `risk-floor`, `fallback-move` or `clamp`, or `work` when none did. `clamped` is true only when the clamp changed the value.

The rules produce `low`, or `max` outside fix round 5, only through the clamp, when the model offers nothing closer.

### D9. Candidates carry efforts
`RuleCandidate = ModelCandidate & { readonly efforts?: readonly Effort[] }`. `ModelCandidate` stays unchanged in contracts, and #36 builds `efforts` from `offeredEfforts` (model-pools).

### D10. Build mode
`BUILD_MODE_SETTINGS = ['auto', 'inline', 'subagent']` belongs to the decider package. The contracts `BuildMode` stays the decided value.

The first matching rule wins:

| Order | Condition | Build mode | Rule |
|---|---|---|---|
| 1 | a unit override is set | the override | `unit-override` |
| 2 | the change setting is `inline` or `subagent` | the setting | `change-setting` |
| 3 | auto: `fixRound ≥ 1` (20-agents.md: retries always go to a subagent with a fresh session) | `subagent` | `retry` |
| 4 | auto: 3 or more units | `subagent` | `unit-count` |
| 5 | auto: difficulty `medium` or higher | `subagent` | `difficulty` |
| 6 | auto: main context usage `≥ 0.6` | `subagent` | `context` |
| 7 | auto: main model's `fit` on the unit profile `< 0.6` | `subagent` | `main-fit` |
| 8 | otherwise | `inline` | `inline` |

The caller passes `mainFit`, computed with `fit(mainScores, unitProfile)`.

Rejected: a tier condition for the main model. Units have no tier, and the knowledge-score tier would add window state to a per-unit check.

### D11. Fix loop
`fixLoopStep(fixRound)`, where round 1 is the first fix after the first failed attempt:

| `fixRound` | Step |
|---|---|
| 1–3 | `resume-implementer` |
| 4 | `fresh-implementer` |
| 5 | `resume-round-four`, effort `max` |
| ≥ 6 | `stuck` |

A value below 1, or a non-integer, is a programming error and throws `RangeError`.

`roundFourOffer(candidates, implementerTier, frontierAllowed)` first drops `frontier` candidates when the switch is off, then returns:
- the candidates whose tier rank is above the implementer's, with offered efforts `low … xhigh`; or
- when none is above (the implementer is already at the highest allowed tier), the candidates of the highest tier present, with offered efforts `['xhigh']`. "Highest allowed tier" is read from the candidates, so `deep` with the switch on but no `frontier` model behaves like the switch off.
- an empty list only when there is no candidate at all.

#36 offers this set to deciders, and the rules use it in round 4.

In round 4 (an implementer with `fixRound === 4` and `previousTier` given), the rules skip the cut:
- they take the lowest tier of the offer that has a usable candidate, else the best of the whole offer;
- an empty offer gives `no-candidate`;
- the model rule is `fix-round-four`;
- effort is `xhigh` (a retry), clamped to the offer's efforts intersected with the model's; when they share no level, the model's own efforts are used for the clamp (decided in the final review of apply).

### D12. Caller contract helper
`orRules(answer, rules)`:
- returns `{ source: 'decider', value }` when `answer.ok`, without calling `rules`;
- otherwise returns `{ source: 'rules', value: rules() }`.

Unit tests use a spy to prove `rules` is not called. #36 must route every decision through it.

### D13. Session decision result
`RulesSessionDecision` extends the contracts `SessionDecision` (`model`, `effort`, `reason`) with:
- `rule` and `effortRule`;
- `tier` and `fit`;
- `knowledgeScore`, so the caller can record the window entry;
- `cutPoints: 'seed' | 'window'`;
- `clamped`.

`reason` is a short readable line, for example `rules: cut → broad, fit 0.82`. Tests assert only that it starts with `rules:`.

## Risks / Trade-offs

- [The approximated knowledge scores are coarse, and many launches share a score] → Ties go to the lower tier, as in pi-jev-pilot. The mix drifts until the window is varied. The caller should record a score for every launch, including decider-decided ones, so the window reflects all work.
- [The seed was calibrated on Jev probabilities, not rule scores] → It applies only below 100 entries. D5 places the bases against the `standard` seed.
- [Effort leaning high costs tokens] → The rules run only when every decider failed. A miss costs a redo.
- [File inference mis-tags a unit] → Tags only add needs, which lowers `fit` for poor matches. The plan's tags dominate, and the plan gate can edit them.
- [The caller passes candidates already filtered by model-pools] → The rules trust them and do not re-check slots or the frontier switch, except in `roundFourOffer` and the cut.

## Migration Plan

None. This is a new package with no persisted data and no config.

## Open Questions

None for this change. The question about the scout brief and Jev's `low` effort is handed to #36 (see brainstorm.md).
