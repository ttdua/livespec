# Launch Without Model Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** A session whose tier has no model runs on the nearest other tier, and a launch that no model can take waits quietly and starts when a model can take it.

**Architecture:** One pure tier walk in `@livespec/decider` serves the rules and the decider path; both learn which models are busy. The session pool passes the setting and the busy models, remembers a refusal with a fingerprint of its inputs, and tries waiting launches on four bus events.

**Tech Stack:** TypeScript, Bun, `bun:test`, valibot, Kysely.

## Global Constraints

- `bun` / `bunx` only; no new dependency.
- No comments in production code except JSDoc that states the contract for the caller.
- Tests live in `packages/<name>/tests/` and `tests/web/`, never under `src/`.
- No lint suppressions. Red test first, then the code.
- Never edit `openspec/specs/` except the Purpose line of Task 4.
- Commits in English, Conventional Commits, scope as given in each task.

## Review Focus

- A tuning or a model edit that arrives while the decider is being asked: the launch asks again afterwards (Task 3, step 4).
- A session closed while it waits with a kept refusal: nothing is kept for it (Task 3, step 4).
- A reviewer with independence on whose only other model is busy: it waits and does not take the implementer's model (Task 2, step 3).
- Fix round 4 with `emptyTier` `down`: the offer still holds higher tiers only (Task 2, step 8).
- A settings patch from an older client that names `allowTierDown`: refused by name, not ignored (Task 1, step 2).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `EMPTY_TIERS`, `EmptyTier` (`@livespec/contracts`) | new | `const EMPTY_TIERS = ["up", "down"] as const`; `type EmptyTier = (typeof EMPTY_TIERS)[number]` | public |
| `ProjectSettings` | modified | `emptyTier: EmptyTier` replaces `allowTierDown: boolean`; default `"up"` | public |
| Stored project settings JSON | modified | holds `emptyTier`; a value without it is read from `allowTierDown` (`true` → `down`, `false` or missing → `up`) | public |
| `reachableTier` (`@livespec/decider`) | new | `(requested: ModelTier, present: ReadonlySet<ModelTier>, emptyTier: EmptyTier) => ModelTier \| undefined` | no |
| `moveRule` (`@livespec/decider`) | new | `(requested: ModelTier, used: ModelTier) => "tier-up" \| "tier-down" \| undefined`; `undefined` when equal | no |
| `ModelRule` | modified | adds `"tier-up"` | no |
| `ChooseModelInput` | modified | `emptyTier: EmptyTier` replaces `allowTierDown`; adds `busy: readonly RuleCandidate[]` | no |
| `SessionRulesInput` | modified | the same two fields | no |
| `SessionTierRule` | modified | adds `"tier-up"`; stored decision records may hold it | no |
| `SessionChoiceInput` | modified | `emptyTier: EmptyTier` replaces `allowTierDown`; adds `busyTiers: readonly ModelTier[]` | no |
| `SessionChoice` (domain) | modified | adds `{ kind: "busy-tier"; effort: EffortChoiceData; tier: SessionTierBlock }` | no |
| `DecisionContext` | modified | `emptyTier?: EmptyTier` (absent means `up`) replaces `allowTierDown?`; adds `busyTiers?: readonly ModelTier[]` (absent means none) | no |
| `SessionPoolDeps.projects.settings` | modified | resolves `{ mode; frontier; emptyTier: EmptyTier }` | no |
| `LaunchDecisions` | modified | adds `keepRefusal(s, inputs: string): void`, `isRefused(s, inputs: string): boolean`, `dropDecision(s): void`, `cutPointsChanged(): void`, `cutPoints(): number`; `forget` also drops the refusal | no |
| `launchInputsOf` | new | `(i: LaunchInputs) => string` in `launch-inputs.ts`; `LaunchInputs = { free, busy: readonly RuleCandidate[]; mode; frontier; emptyTier; reviewerIndependence: boolean; priority: Priority; signals: readonly RiskSignal[]; cutPoints: number }` | no |
| `offerFor` | new | `(core: PoolCore, r: SessionRecord, settings: { frontier: boolean }) => Promise<Offer>` in `launch-offer.ts`; `Offer = { eligible, free, busy: readonly RuleCandidate[]; leftOut: readonly AgentId[] }`; `eligible` is before the round-four offer, for pins | no |
| `DeciderStore.listTuningDecisions` | modified (final review) | same signature; `limit` counts sessions with a decision that chose a model, and every session decision since the oldest of them is returned, refusals included, with the effort decisions of the returned sessions. Reason: counting rows let refusals push samples out of the tuning window | no |
| `subscribeLaunchTriggers` | new | `(core: PoolCore) => () => void` in `launch-triggers.ts` | no |

---

## Task 1: Project setting `emptyTier` — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/kernel/values.ts`
- Modify: `packages/projects/src/domain/values.ts`, `packages/projects/src/domain/validate-settings.ts`
- Modify: `apps/web/src/lib/server/composition/wire-sessions.ts`
- Test: `packages/projects/tests/domain/validate-settings.test.ts`, `packages/projects/tests/domain/project-settings.test.ts`, `packages/projects/tests/store/repositories.test.ts`, `packages/projects/tests/testing/repository-contract.ts`
- Test: `tests/web/composition/project-settings.test.ts`, `tests/web/composition/units-adapters.test.ts`, `tests/web/composition/loop-adapters.test.ts`, `tests/web/projects/project-forge.test.ts`, `tests/web/projects/support.ts`, `tests/web/projects/clone-http.test.ts`

**Interfaces:** Produces `EMPTY_TIERS`, `EmptyTier`, `ProjectSettings.emptyTier`.

- [ ] **Step 1:** In `validate-settings.test.ts`, replace the `allowTierDown` tests of `validateProjectSettings`; `full` holds `emptyTier: "down"`:

```ts
const { emptyTier: _omit, ...older } = full;
const read = (v: unknown) => {
  const r = validateProjectSettings(v);
  if (!r.ok) throw new Error("expected success");
  return r.value;
};
test.each([
  [{ ...older, allowTierDown: true }, "down"],
  [{ ...older, allowTierDown: false }, "up"],
  [older, "up"],
])("an older value reads its direction: %#", (value, expected) => {
  expect(read(value).emptyTier).toBe(expected);
  expect(read(value)).not.toHaveProperty("allowTierDown");
});
test("a corrupt older value is refused", () => {
  expect(paths({ ...older, allowTierDown: "yes" })).toEqual(["settings.allowTierDown"]);
});
test("both settings together are refused", () => {
  expect(paths({ ...full, allowTierDown: true })).toEqual(["settings.allowTierDown"]);
});
```

- [ ] **Step 2:** In the patch tests of the same file: `{ emptyTier: "none" }` gives the path `settings.emptyTier`; `{ emptyTier: "down" }` is accepted unchanged; `{ allowTierDown: true }` gives the path `settings.allowTierDown`.
- [ ] **Step 3:** In `project-settings.test.ts`: a new project has `emptyTier` `"up"`; the patch `{ emptyTier: "down" }` is stored and the event payload is `{ version: 2, changed: ["emptyTier"] }`.
- [ ] **Step 4:** In `repositories.test.ts`, replace the legacy test with one per stored JSON: `allowTierDown` `true`, `false`, missing, and `"yes"`; expect `down`, `up`, `up`, and a throw matching `/p1/`. A stored `emptyTier` `"up"` together with `allowTierDown` `true` throws the same way. Add one for a history row stored with `allowTierDown` `true`: it reads `down`. Set `emptyTier: "down"` in `SETTINGS` of `repository-contract.ts`, a non-default value for the round trip.
- [ ] **Step 5:** Run `bun test packages/projects`. Expected: FAIL, because `emptyTier` is unknown.
- [ ] **Step 6:** Add `EMPTY_TIERS` and `EmptyTier` next to `MODEL_TIERS`. In `values.ts` replace the field and the default. In `validate-settings.ts` replace the check by `projectField("emptyTier", oneOf(EMPTY_TIERS))`, add `upgraded(raw: Record<string, unknown>): Record<string, unknown>`, used only by `validateProjectSettings` before its checks, and require every key. For a value without `emptyTier`, `upgraded` adds it (`down` only for `allowTierDown` `true`) and removes `allowTierDown` when that is a boolean. A corrupt `allowTierDown` stays, so the checks report it as the only issue. A value with `emptyTier` is not changed.
- [ ] **Step 7:** In `projectSettingsOf` keep the pool's `allowTierDown` shape for this task: `allowTierDown: emptyTier === "down"`. Replace the field in the listed `tests/web` fixtures by `emptyTier: "up"`; only the first test of `composition/project-settings.test.ts` stores `emptyTier: "down"` and still expects `allowTierDown: true`.
- [ ] **Step 8:** Run `bun test packages/projects packages/contracts tests/web/composition tests/web/projects && task lint:types`. Expected: PASS.
- [ ] **Step 9:** Commit `feat(projects): replace allowTierDown by emptyTier (#368)`.

---

## Task 2: Tier choice in both directions — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5, 2.6
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `packages/decider/src/rules/tier-walk.ts`, `packages/decider/tests/rules/tier-walk.test.ts`, `packages/session-pool/src/server/launch-offer.ts`, `packages/decider-system-one/src/domain/tuning/launch-decisions.ts`
- Modify: `packages/decider/src/index.ts`, `packages/decider/src/rules/candidate.ts`, `packages/decider/src/rules/choose-model.ts`, `packages/decider/src/rules/session.ts`
- Modify: `packages/decider-system-one/src/domain/records.ts`, `packages/decider-system-one/src/domain/session-choice.ts`, `packages/decider-system-one/src/domain/tuning/samples.ts`, `packages/decider-system-one/src/domain/tuning/creation.ts`, `packages/decider-system-one/src/store/parse-stored.ts`, `packages/decider-system-one/src/server/types.ts`, `packages/decider-system-one/src/server/session-decision.ts`, `packages/decider-system-one/src/server/session-record.ts`, `packages/decider-system-one/src/server/decision-events.ts`
- Modify: `packages/session-pool/src/server/deps.ts`, `packages/session-pool/src/server/launch-decision.ts`, `apps/web/src/lib/server/composition/wire-sessions.ts`
- Test: `packages/decider/tests/rules/choose-model.test.ts`, `packages/decider/tests/rules/session.test.ts`, `packages/decider/tests/rules/effort.test.ts`
- Test: `packages/decider-system-one/tests/domain/session-choice.test.ts`, `packages/decider-system-one/tests/domain/tuning/samples.test.ts`, `packages/decider-system-one/tests/domain/tuning/creation.test.ts`, `packages/decider-system-one/tests/server/session-decision.test.ts`, `packages/decider-system-one/tests/testing/store-contract.ts`, `packages/decider-system-one/tests/testing/tuning-records.ts`
- Test: `packages/session-pool/tests/testing/testbed.ts`, `packages/session-pool/tests/server/launch.test.ts`, `packages/session-pool/tests/server/pool-listeners.test.ts`, `tests/web/composition/project-settings.test.ts`

**Interfaces:** Consumes `EmptyTier`. Produces `reachableTier`, `moveRule`, the modified inputs of the Contracts table, and `offerFor`.

- [ ] **Step 1:** Write `tier-walk.test.ts` as a table over `reachableTier`:

| requested | present | `up` | `down` |
|---|---|---|---|
| basic | broad, deep | broad | broad |
| broad | basic, deep | deep | basic |
| deep | basic, broad | broad | broad |
| broad | broad, deep | broad | broad |
| broad | frontier | none | none |
| frontier | frontier, deep | frontier | frontier |
| frontier | basic, deep | deep | deep |
| basic | (empty) | none | none |

  and `moveRule("basic", "deep")` is `tier-up`, `moveRule("deep", "basic")` is `tier-down`, `moveRule("deep", "deep")` is `undefined`. Run `bun test packages/decider/tests/rules/tier-walk.test.ts`: FAIL. Implement and export both: PASS.
- [ ] **Step 2:** Rewrite `choose-model.test.ts` to the new input (`busy` defaults to `[]` in a local helper) with one test per scenario of "Used tier" and "Model choice in the used tier". Assertions that are not in the specs word for word: a moved choice with fit 0.4 has rule `tier-up`, not `below-threshold`; with `busy: [cand("a", "basic", 0.9)]` and a free `basic` candidate of fit 0.7, the free one is chosen with rule `cut`.
- [ ] **Step 3:** Add the reviewer tests to `choose-model.test.ts`: `avoid` a, the only `broad` one, with a `deep` candidate b and `up` gives b, `tier-up`; `avoid` a with only a `frontier` candidate besides gives a, `cut`; `avoid` a, free, with another `broad` candidate busy gives `no-candidate`. Fits are 0.8.
- [ ] **Step 4:** Run `bun test packages/decider`: FAIL. Implement in `choose-model.ts`: remove `tierWalk` and `walk`; `chooseModel` finds the tier with `reachableTier` over the tiers of `candidates` and `busy`, first without `avoid` in both lists, then with it when no tier was found; then picks the best usable, else the best free candidate of that tier. Pass both fields through `session.ts`. `tier-up` stays out of `FALLBACK_RULES`; add an effort test: a low unit with rule `tier-up` (whatever the fit, which the function does not take) gives `{ effort: "medium", rule: "work", clamped: false }`. In `session.test.ts`, "tier move is reported" uses `emptyTier: "down"`, and "no move with tier down off" is removed. Run again: PASS.
- [ ] **Step 5:** In `session-choice.test.ts` (helper options `emptyTier`, `busyTiers`) cover the scenarios of "Used tier on the decider path"; a busy used tier gives `kind` `"busy-tier"` without `tier.used`, also when the answer has no model probabilities and names a model of another tier; only a `frontier` candidate for a `broad` request gives `kind` `"empty-tier"`.
- [ ] **Step 6:** In `session-decision.test.ts`: a busy requested tier calls the rules thunk 0 times and stores one record with entry `rules`, `answeredBy` `A`, requested `basic`, no `used`; an upward move logs a warning and publishes `{ requested: "basic", used: "broad" }`; every entry failing with rules that return rule `tier-up` from `basic` to `broad` records and publishes the move; the tests that used an empty `broad` tier now offer one `frontier` candidate, answered as `model` with `modelProbabilities: [1]`, and keep the three offered tiers; the risk block test of "Rules after an empty tier hold no risk block" does the same. The log message becomes `tier moved`. Add a record with rule `tier-up` to `store-contract.ts`.
  In `samples.test.ts`: the three new scenarios of `decider-tuning`, with a record whose `answer` is `null`. `sessionRecord` in `tuning-records.ts` stores `answer: null` today; it gets a non-null default and an option `refused: true` that stores `null`. In `creation.test.ts`: a main session decided twice, with one scored milestone, gives one pair with the later creation score.
- [ ] **Step 7:** Run `bun test packages/decider-system-one`: FAIL. Implement: `tierSamples` and `effortSamples` in `samples.ts` first reduce the current session decisions to the latest one with a non-null `answer` per `sessionId` (a record without a `sessionId` stands for itself); `creationPairs` in `creation.ts` uses the same helper, `launchDecisions(records: readonly DecisionRecord[]): readonly DecisionRecord[]` in `domain/tuning/launch-decisions.ts`, before its own filters; `usedTier` is replaced by `reachableTier` over the tiers of the request's candidates and `busyTiers`; `decide` commits `noCandidateDraft` for `busy-tier`; add `"tier-up"` to `SessionTierRule` and `TIER_RULES`. Run again: PASS.
- [ ] **Step 8:** In `launch.test.ts` and `testbed.ts` (`settings.emptyTier`, default `"up"`):
  - "Missing tier does not stop a launch": models `broad` and `deep`, decider stalled, a scout runs on the `broad` one.
  - "Busy tier holds the launch": models `basic` (`sessionLimit: 1`, busy) and `broad`, decider stalled; `pending` until the turn finishes, then the `basic` model.
  - "Empty tier keeps the session pending" uses one `frontier` model, `settings: { frontier: true }`, and an answer for tier `deep` with `tierProbabilities: { basic: 0, broad: 0, deep: 1, frontier: 0 }`.
  - The two "Tier down setting reaches the decision" tests use `emptyTier: "down"` with models `basic` and `deep` and tier `broad` for the decider path.
  - "Unusable tier answer stays inside the offer" expects rule `tier-up`; the same case with `emptyTier: "down"` still runs on the `deep` model.
- [ ] **Step 9:** In `pool-listeners.test.ts`, "Eligible models that cannot be used" and "Unusable while another model is busy" use `frontier` models with `settings: { frontier: true }`.
- [ ] **Step 10:** In `tests/web/composition/project-settings.test.ts`, the stored direction `down` is returned as `emptyTier: "down"` and a failed lookup gives `emptyTier: "up"`. Run `bun test packages/session-pool tests/web/composition`: FAIL. Implement: move `eligible`, `offerOf` and `withEfforts` from `launch-decision.ts` to `launch-offer.ts` behind `offerFor`; `decideAmong` passes `emptyTier`, `busy` to the rules and `busyTiers` to the context; `projectSettingsOf` returns `emptyTier`, `"up"` when the lookup fails. Run again: PASS.
- [ ] **Step 11:** Run `bun test packages/decider packages/decider-system-one packages/session-pool tests/web/composition && task lint:types && task lint:ts`. Expected: PASS.
- [ ] **Step 12:** Commit `feat(decider): use the nearest tier when the needed one is empty (#363)`.

---

## Task 3: Waiting launches — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:**
- Create: `packages/session-pool/src/server/launch-triggers.ts`, `packages/session-pool/src/server/launch-inputs.ts`
- Create: `packages/session-pool/tests/server/waiting-launch.test.ts`, `packages/session-pool/tests/server/launch-inputs.test.ts`
- Modify: `packages/session-pool/src/server/pool.ts`, `packages/session-pool/src/server/launch.ts`, `packages/session-pool/src/server/launch-decision.ts`, `packages/session-pool/src/server/launch-decisions.ts`, `packages/session-pool/src/server/scheduler.ts`
- Test: `packages/session-pool/tests/server/scheduler-wake.test.ts`, `packages/session-pool/tests/testing/testbed.ts` (option `probe`, passed to the pools instead of `new ScriptedAgentProbe({})`; functions `setSettings`, `setTotalSessions` and `holdSession()`, which holds the next session decision as `holdEffort` does)

**Interfaces:** Consumes `offerFor`, `EmptyTier`, `PoolCore.kick`. Produces the `LaunchDecisions` additions, `launchInputsOf`, `subscribeLaunchTriggers`.

- [ ] **Step 1:** In `waiting-launch.test.ts`, write the tests of "Waiting launches follow changes", except "Failed pass does not stop later ones". Changes go through `bed.pools.editModel`, `bed.pools.checkAgent`, and published `project.settings-changed` and `app.settings-changed` events only; no `recover`, no `slots.release`, no `schedulerPass`. "Publisher does not wait": `bed.port.create` returns a promise that a `gate()` opens; `await bed.pools.editModel(...)` resolves while the session is still `starting`; open the gate before the test ends. "Ready agent": the agent starts with `lastCheck.ok` `false`, and the probe answers `ok({ models: [{ id: "model-a", thinkingLevels: ["low", "high"] }] })`. "Changed project setting": after the switch, `answerNext` names the model with tier `frontier` and no probabilities. "Orchestrator pool": a published `pools.changed` of that scope causes no read of the eligible models.
- [ ] **Step 2:** Run `bun test packages/session-pool/tests/server/waiting-launch.test.ts`: FAIL. Implement `subscribeLaunchTriggers` for `pools.changed` (scope `worker`), `project.settings-changed`, `app.settings-changed` and `decider.tuned` (parameter `tier-cuts`, which calls `core.decisions.cutPointsChanged()` first). The handlers call `core.kick()` and return without its promise. Add it to `subscriptions` in `pool.ts`. Run again: PASS.
- [ ] **Step 3:** In `launch-inputs.test.ts`: `launchInputsOf` gives equal strings for equal inputs and for candidates in another order; a different string when one of these changes: a candidate moves from free to busy, tier, a score, cost, efforts, mode, frontier, `emptyTier`, `reviewerIndependence`, priority, signals, cut point counter. Run: FAIL. Implement with `JSON.stringify` over the fields, candidates sorted by agent id and model id. Run: PASS.
- [ ] **Step 4:** In `waiting-launch.test.ts`, the four tests of "Waiting launch asks once", with one `frontier` model and `settings: { frontier: true }` so that every scout decision ends with `no-candidate`:

```ts
for (let i = 0; i < 10; i += 1) await schedulerPass(bed);
expect(bed.decider.requests).toHaveLength(1);
expect(await sessionDecisions(bed)).toHaveLength(1);
```

  Then: an edit of the model's tier asks once more; a published `decider.tuned` with `tier-cuts` asks once more; with `getTierParameters` throwing and `sessionRules` returning `no-candidate`, one more pass after the first attempt makes 2 calls of `sessionRules`. `sessionDecisions(bed)` is a local helper: `bed.deciderStore.listDecisions(CHANGE)` filtered by `kind === "session"`. And from Review Focus: a tuning published while `holdSession()` holds the decision asks again afterwards; after a waiting session is closed, `bed.pool` holds nothing for it (test `createLaunchDecisions` directly: `forget` makes `isRefused` false).
- [ ] **Step 5:** Run: FAIL. Implement: `decideAmong` tells a `no-candidate` of the list apart from its other failures; `decideLaunch` builds the inputs string after the offer, the independence and the signals were read and before the list is asked, returns at once when `isRefused`, and keeps the refusal on `no-candidate`. `noModel` is computed as before in both cases. Run again: PASS.
- [ ] **Step 6:** Write the three tests of "Waiting launch checks its model" with free models `model-a` and `model-b`, the first decision naming `model-a`, and `bed.deps.pools.slots.acquire` wrapped so that its first call answers `no-free-slot`. After `editModel(model-a, { enabled: false })` the request count is 2 and the session runs on `model-b`; after a `schedulerPass` without an edit the count stays 1 and it runs on `model-a`; after `model-a` was saved in `bed.poolsRepo`, followed by a `schedulerPass`, with `thinkingLevels` up to `high` for a decided `xhigh`, the count is 2.
- [ ] **Step 7:** Run: FAIL. Implement in `decisionFor`: a kept decision is returned only when its model is in `free` or `busy` of `offerFor` and `pools.offeredEfforts` of the model is empty or holds its effort; otherwise `dropDecision` and decide. Run again: PASS.
- [ ] **Step 8:** In `scheduler-wake.test.ts`, which builds `createScheduler` directly: an `orderOf` that rejects once makes `run()` reject, and the next `run()` serves the request; when `orderOf` is held, `run()` is called a second time and `orderOf` then rejects, the request is served without another call and one warning is logged. In `waiting-launch.test.ts`, "Failed pass does not stop later ones": `bed.repo.listBySubject` rejects once during a `schedulerPass(bed)`, then `editModel` enables the model and the session is created. Run: FAIL. In `loop`, a pass that throws with `takeAgain()` true logs a warning by code only and goes on; otherwise `current` is cleared and the error rethrown. Run again: PASS.
- [ ] **Step 9:** Run `bun test packages/session-pool packages/fix-loop tests/web/composition && task lint:types && task lint:ts`. Expected: PASS.
- [ ] **Step 10:** Commit `fix(session-pool): wake waiting launches and ask the decider once (#368)`.

---

## Task 4: Documentation and full check — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Easy
**Blocked by:** Task 3

**Files:**
- Modify: `docs/design/workbench/01-workflow.md`, `openspec/specs/decider-tier-scoring/spec.md` (Purpose only)

- [ ] **Step 1:** In the settings table of `01-workflow.md`, after `frontier switch`, add `| project | \`emptyTier\` | \`up\` |`. In "Pools and deciders" add one bullet: when the needed tier has no eligible model, the nearest tier in the direction of `emptyTier` is used, then the other direction, never `frontier`; a busy model is waited for; a waiting launch is tried again when models, settings or cut points change.
- [ ] **Step 2:** In the Purpose of `decider-tier-scoring`, replace the bullet on `allowTierDown` by: ``- the project setting `emptyTier` for a tier without an eligible model (nearest tier in that direction, then the other), never to `frontier` and never silent;``.
- [ ] **Step 3:** Run `rg -n "allowTierDown" packages apps tests docs`. Expected: only `packages/projects/src/domain/validate-settings.ts` and the tests of older settings.
- [ ] **Step 4:** Run `task check`, `task test:os` and `task e2e`. Expected: PASS, with no new recording.
- [ ] **Step 5:** Commit `docs(workflow): describe emptyTier (#368)`.

---

## Scenario → test

`decider-rules`
- Tier moves down, never to frontier; Only frontier candidates outside a frontier cut; Empty tier moves up; Setting picks the direction; Other direction as a last resort; Weak fit does not leave the tier; Busy tier is not empty; Busy target of a move is waited for → `packages/decider/tests/rules/choose-model.test.ts`, same names (Task 2, step 2)
- Best fit in the cut tier; Cut gives frontier; Nothing reaches the threshold → `choose-model.test.ts`, same names (Task 2, step 2)
- Frontier is not a move target → `choose-model.test.ts`
- Reviewer avoids the implementer's model; Verifier avoids the implementer's model even below the threshold; Reviewer keeps the only model; Reviewer may use the implementer's model when independence is off; Verifier may use the implementer's model when independence is off; Other roles ignore the setting; No candidate → `packages/decider/tests/rules/session.test.ts` (existing)
- Reviewer moves to another tier rather than use the implementer's model; Implementer's model is kept when only frontier remains; Busy other model is waited for → `choose-model.test.ts` (Task 2, step 3)
- Risk floor; Fallback move raises effort; Never max; Risk floor that changes nothing → `packages/decider/tests/rules/effort.test.ts` (existing)
- Move up keeps the effort → `effort.test.ts` (Task 2, step 4)
- Decision is complete and repeatable; Tier move is reported → `session.test.ts`
- Decider answered; Decider failed; Empty tier → the existing tests of `orRules` in `packages/decider/tests`

`decider-tier-scoring`
- Down moves to the nearest lower tier; Up moves to the nearest higher tier; Nothing in the preferred direction; Round four stays inside the offer → `packages/decider-system-one/tests/domain/session-choice.test.ts` (Task 2, step 5)
- Busy requested tier is waited for; Busy tier without model probabilities; Busy tier records one decision; Only frontier calls the rules; Tier move is visible; Move up by the rules is visible; Rules tier differs from the requested tier; Empty tier with no rules candidate; Every entry failed and no rules candidate → `packages/decider-system-one/tests/server/session-decision.test.ts` (Task 2, step 6)
- Highest probability inside the tier; Tie goes to the first given; Answered model outside the tier without probabilities; Answered model in the lower tier after a move; Reviewer has no restriction by default → `session-choice.test.ts` (existing, new option names)

`decider-system-one`
- Busy tier does not call the rules → `session-decision.test.ts` (Task 2, step 6)
- Timeout falls through to the next entry; All entries fail; No entry enabled; Unoffered model is rejected; Unoffered effort is rejected; No rule after a valid answer; Risk floor is not a rule → existing tests in `packages/decider-system-one/tests/server/`, unchanged
- Rules after an empty tier hold no risk block → existing test, set-up of Task 2, step 6
- Floor cause from both; Block without a floor; Retired signal name is dropped on read; Effort decision records its risk answers → existing tests, unchanged

`decider-tuning`
- Refused decision never enters; Launch decided on two models counts once; Session decided again counts once → `packages/decider-system-one/tests/domain/tuning/samples.test.ts` (Task 2, step 6)
- Reviewer decisions enter; Rules decisions never enter; Answer without probabilities never enters; Tier down keeps Jev's score; Rules after an empty tier; Modes are not mixed; Window keeps the latest samples; Older rubric never enters; Subagent gives its creation score; First milestone replaces the creation score; One sample per phase segment; Chat decision counts as a trigger decision; Batch with a phase trigger starts a segment; Kept level gives no sample; Session of an older rubric gives no sample → existing tests in `packages/decider-system-one/tests/domain/tuning/` and `tests/server/`, unchanged

`project-settings`
- Defaults match the workflow settings table; Tier down can be turned on → `packages/projects/tests/domain/project-settings.test.ts` (Task 1, step 3)
- Non-boolean tier down is refused; Unknown direction is refused → `packages/projects/tests/domain/validate-settings.test.ts` (Task 1, step 2)
- Settings round-trip through SQLite; Fake and SQLite repositories behave alike → `packages/projects/tests/testing/repository-contract.ts`
- Corrupt stored settings fail the read; Settings stored before the setting existed; Replaced setting is read; Corrupt replaced setting fails the read; Older history is read; Both settings stored fail the read → `packages/projects/tests/store/repositories.test.ts` (Task 1, step 4)

`session-pool`
- Enabled model starts the launch; Ready agent starts the launch; Changed project setting starts the launch; Publisher does not wait; Raised session limit starts the launch; Orchestrator pool changes nothing → `packages/session-pool/tests/server/waiting-launch.test.ts` (Task 3, step 1)
- Unchanged candidates ask once; Changed candidates ask again; Changed cut points ask again; Temporary failure is asked again → `waiting-launch.test.ts` (Task 3, step 4)
- Failed pass does not stop later ones → `scheduler-wake.test.ts` and `waiting-launch.test.ts` (Task 3, step 8)
- Decided model disabled while waiting; Decided model still eligible; Decided effort no longer offered → `waiting-launch.test.ts` (Task 3, step 6)
- Missing tier does not stop a launch; Busy tier holds the launch; Unusable tier answer stays inside the offer → `packages/session-pool/tests/server/launch.test.ts` (Task 2, step 8)
- Eligible models that cannot be used; Unusable while another model is busy → `packages/session-pool/tests/server/pool-listeners.test.ts` (Task 2, step 9)
- Decider picks the model; Decision is linked to the session; Every decider fails; No candidate keeps the session pending; Effort is clamped; Unknown agent is not offered for a reviewer; Only unknown agents keep a reviewer pending; Unknown agent still serves writing roles; Next decision uses the changed independence setting; Failed setting read counts as off; Rules fallback honours the setting; Launch request carries the brief and facts; Each candidate carries its own efforts; Launch without a brief; Launch sends the derived signal; Rules fallback sees the risk; Host without a sandbox keeps a reviewer pending; Host without a sandbox still runs writing roles; Attempt history is sent → existing tests in `packages/session-pool/tests/server/`, unchanged
- Decider sees higher tiers only; Already at the highest tier; Busy higher tier is waited for → existing tests in `launch.test.ts`, unchanged
- No model for the role; No model while the pool is busy; Full slots are not a block → existing tests in `pool-listeners.test.ts`, unchanged
