# Decider Risk Signals Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Risk reaches the decider: a derived `migration` signal and two risk questions, with a `high` effort floor at creation and on re-decisions.

**Architecture:** A pure signal derivation in `@livespec/decider`; rubric v2 and the wire mapping in `@livespec/decider-system-one`, then a pure floor step applied after the cut points and recorded inside the stored effort JSON; the session pool derives each session's signals per decision through a new `riskFiles` port implemented over the units repository in the composition root.

**Tech Stack:** TypeScript, Bun (`bun test`), valibot (stored JSON), Kysely/SQLite (no migration).

## Global Constraints

- Bun only; exact versions; no new dependency; no DB migration.
- `decider-system-one` `domain` stays pure (imports only `@livespec/contracts`, `@livespec/decider`, relative; guard `tests/repo/decider-system-one-guard.test.ts`).
- Rubric version 2; the version 1 fingerprint stays pinned unchanged.
- Risk threshold `0.7`, strictly above; a constant of `SESSION_RUBRIC`, never stored.
- The decider never receives matched paths; only `RISK_SIGNALS` names, each with its meaning.
- Lint is strict in production code; no suppression without an owner-approved `lint/exceptions.json` entry.
- TDD: the failing test first in every task.

## Review Focus

- A context holding a legacy or unknown signal name (`touches-auth`, `payments`) → dropped at the wire, never floors (Task 1 `knownSignals` test; Task 3 Step 3 "Unknown signal name is dropped"; Task 4 Step 1 "unknown name does not floor").
- A model that offers no `high` → floor goes upward to `xhigh`, or keeps the highest offered when nothing is above (Task 4 Step 1).
- A stored decision written before this change (no `risk` block) → reads back unchanged in memory and SQLite stores (Task 4 Step 6).
- The units read fails or the change has no plan yet → no signal, warning logged, launch and milestone still decided (Task 5 Steps 1–3).
- A re-decision whose lowering check kept the current level while a signal is present → no floor entry, `noop` true (Task 4 Step 1 "no floor when not raised"; Task 4 Step 5).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `RISK_SIGNALS`, `RiskSignal` | new | `const RISK_SIGNALS = ["migration"] as const; type RiskSignal = (typeof RISK_SIGNALS)[number]` in `packages/decider/src/rules/risk.ts`, exported from `@livespec/decider` | no (workspace) |
| `RISK_SIGNAL_MEANINGS` | new | `Readonly<Record<RiskSignal, string>>`; `migration`: `"changes a database schema or data migration; applied when released, and reverting the code does not undo it"` | no |
| `riskSignalsOf` | new | `(files: readonly string[]) => readonly RiskSignal[]` | no |
| `knownSignals` | new | `(names: readonly string[]) => readonly RiskSignal[]`, keeps known names once, in `RISK_SIGNALS` order | no |
| `isDataFile` | new | `(file: string) => boolean` in `packages/decider/src/rules/profile.ts`, the `data` tag test | no |
| `SessionDecision.riskProbabilities` | modified | `readonly riskProbabilities?: Readonly<{ irreversible?: number; security?: number }>` | no |
| `RiskQuestion` | new | `type RiskQuestion = "irreversible" \| "security"` in `domain/rubric.ts`; wire keys `risk:irreversible`, `risk:security` | no |
| `SessionRubric` | modified | `version: 2`; adds `readonly riskThreshold: number` (0.7) and `readonly risks: Readonly<Record<RiskQuestion, { readonly instructions: string; readonly criteria: { readonly true: string; readonly false: string } }>>`; effort `inspect` adds `` `riskSignals` `` | no |
| Wire state `riskSignals` | modified | `readonly { signal: RiskSignal; means: string }[]` (was `string[]`), session and effort requests | no (System One request) |
| `RiskBlock` | new | `{ readonly signals: readonly RiskSignal[]; readonly probabilities?: Readonly<{ irreversible?: number; security?: number }>; readonly threshold: number; readonly floor?: { readonly from: Effort; readonly cause: "signal" \| "answer" \| "signal-and-answer" } }` in `domain/records.ts` | no |
| `DecisionRecord.effort.risk` | modified | `readonly risk?: RiskBlock` in the effort payload, stored in the existing `effort` JSON column | no (stored, additive) |
| `riskJson` | new | valibot schema in `store/parse-stored.ts`: `signals: v.array(v.string())` (lenient, so a retired signal never corrupts a row), `probabilities` optional record of finite, `threshold` finite, `floor` optional `{ from: picklist(EFFORTS), cause: picklist([...]) }` | no |
| `riskFloor` | new | `(i: { level: Effort; offered: readonly Effort[]; signals: readonly RiskSignal[]; probabilities: RiskBlock["probabilities"] \| undefined; threshold: number }) => { level: Effort; block: RiskBlock }` in `domain/risk-floor.ts` | no |
| `EffortChoiceData.risk` | modified | `readonly risk?: RiskBlock` (session path) in `domain/session-choice.ts` | no |
| `EffortChoice.risk` | modified | `readonly risk?: RiskBlock` (effort path) in `server/types.ts` | no |
| `SessionPoolDeps.riskFiles` | new | `(subject: SessionSubject) => Promise<readonly string[]>` | no |
| `sessionRiskSignals` | new | `(core: RiskCore, r: SessionRecord) => Promise<readonly RiskSignal[]>` in `packages/session-pool/src/server/risk-signals.ts`, where `RiskCore` is `{ deps: Pick<SessionPoolDeps, "riskFiles" \| "logger"> }` (deviation, internal: narrowed from `PoolCore` so the unit test needs no full core; `PoolCore` satisfies it) | no |
| `withRisk` | new | `(work: Work, signals: readonly RiskSignal[]) => Work` (non-empty signals → `{ ...work, risky: true }`; empty → the same `work`; never sets `false`) in the same file | no |
| `riskFilesOf` | new | `(units: Pick<UnitRepository, "units">) => SessionPoolDeps["riskFiles"]` in `apps/web/.../wire-sessions.ts` | no |

---

## Task 1: Risk signals from files — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/decider/src/rules/profile.ts`, `packages/decider/src/index.ts`
- Create: `packages/decider/src/rules/risk.ts`, `packages/decider/src/rules/risk.test.ts`

**Interfaces:** Produces `RISK_SIGNALS`, `RiskSignal`, `RISK_SIGNAL_MEANINGS`, `riskSignalsOf`, `knownSignals`, `isDataFile`.

- [ ] **Step 1:** Write `risk.test.ts`: `riskSignalsOf(["src/app.ts","db/migrations/002_add.ts"])` → `["migration"]`; `["schema.sql"]` → `["migration"]`; `["a.sql","db/migrations/001.ts"]` → `["migration"]`; `["src/auth/login.ts",".github/workflows/release.yml","web/Button.svelte"]` → `[]`; over a local list of the inference table files (`web/Button.tsx`, `styles/app.scss`, `schema.sql`, `db/migrations/002_add.ts`, `Dockerfile`, `.github/workflows/ci.yml`, `scripts/release.sh`, `src/domain/order.ts`), `riskSignalsOf([f]).length > 0 === inferUnitTags([f]).includes("data")`; `RISK_SIGNAL_MEANINGS.migration` contains `"reverting the code does not undo"`; `knownSignals(["touches-auth","migration","migration"])` → `["migration"]`.
- [ ] **Step 2:** `bun test packages/decider/src/rules/risk.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Extract `isDataFile` in `profile.ts` and use it in the `data` rule; implement `risk.ts`; export from `src/index.ts`.
- [ ] **Step 4:** `bun test packages/decider` → PASS (profile tests unchanged).
- [ ] **Step 5:** Commit `feat(decider): derive the migration risk signal from file paths`.

---

## Task 2: Risk probabilities on the decider port — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/ports/decider/port.ts`, `validate.ts`, `fake.ts` (only if the copy needs it)
- Test: `packages/contracts/src/ports/decider/validate.test.ts`, `fake.test.ts`

**Interfaces:** Produces `SessionDecision.riskProbabilities`.

- [ ] **Step 1:** In `validate.test.ts`: a session answer with `riskProbabilities: { irreversible: 0.8 }` is `ok` with it; without it `ok` without it; `{ security: 1.4 }`, `{ other: 0.2 }` or a non-object → `invalid-answer`. In `fake.test.ts`: an arranged session answer with `riskProbabilities` comes back equal and `not.toBe` the arranged object.
- [ ] **Step 2:** `bun test packages/contracts/src/ports/decider` → FAIL.
- [ ] **Step 3:** Add the field; extend `validateSessionExtras` (keys among `irreversible`/`security`, `isProbability` values); the fake already `structuredClone`s.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(contracts): carry risk probabilities on session decisions`.

---

## Task 3: Rubric v2 and the risk wire — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2

**Files:**
- Modify: `packages/decider-system-one/src/domain/rubric.ts`, `rubric.test.ts`, `wire.ts`, `wire.test.ts`
- Modify (fixtures using unknown signal names): `packages/decider-system-one/src/testing/service-kit.ts`, `server/decisions.test.ts`, `domain/context.test.ts` if it asserts sent state

**Interfaces:**
- Consumes: `RISK_SIGNALS`, `RISK_SIGNAL_MEANINGS`, `knownSignals` (Task 1); `SessionDecision.riskProbabilities` (Task 2).
- Produces: `SessionRubric` v2, `RiskQuestion`. `DecisionContext.riskSignals` and the encoded context keep `string[]`.

- [ ] **Step 1 (rubric):** In `rubric.test.ts`, add a test-local `RUBRIC_V1` constant copied verbatim from today's `SESSION_RUBRIC` (same key order, its own local type) whose fingerprint must equal the unchanged entry `1`; add entry `2` for `SESSION_RUBRIC`; change "version is 1" to `RUBRIC_VERSION === 2`; levels equal the v1 `WHAT` table; `riskThreshold === 0.7`; the effort instruction's `inspect` adds `` `riskSignals` `` (update the existing inspect test); each risk instruction contains `` `work` ``, `` `facts` ``, `` `riskSignals` ``, "never" file contents and "low" for an undescribed change; criteria equal the spec table "Rubric version 2 risk anchors" verbatim.
- [ ] **Step 2:** `bun test packages/decider-system-one/src/domain/rubric.test.ts` → FAIL; implement v2; compute and pin the v2 fingerprint; → PASS.
- [ ] **Step 3 (wire tests):** In `wire.test.ts`: the session request's question keys are exactly `tier`, `model`, `effort`, `risk:irreversible`, `risk:security`, the two risk ones of type `noul` with the rubric texts; context `["migration"]` → `state.riskSignals` `[{ signal: "migration", means: RISK_SIGNAL_MEANINGS.migration }]`; context `["touches-auth","migration"]` → only `migration`; a request whose `facts.files` holds `db/migrations/002_add.ts` holds that path nowhere else in `state`; the effort request holds the same `riskSignals` objects and only the `effort` question; answers `risk:irreversible` noul 0.8 and `risk:security` 0.1 → `riskProbabilities { irreversible: 0.8, security: 0.1 }`; no risk answers → valid without it; `risk:security` noul 1.4 or type `choice` → invalid. Update existing fixtures that send `payments`/`touches-auth` and assert the sent state (`wire.test.ts` ~lines 37, 203, 215, 287): use `migration`, or expect the unknown name dropped.
- [ ] **Step 4:** Run → FAIL; implement in `sessionWire`, `effortWire`, `sessionFrom` (reuse `readNoul` for present answers); → PASS.
- [ ] **Step 5:** `grep -rn "touches-auth\|payments" packages/decider-system-one/src` and update the remaining fixtures (`service-kit.ts`, `decisions.test.ts`) so no test relies on an unknown name reaching the wire; `bun test packages/decider-system-one` → PASS.
- [ ] **Step 6:** Commit `feat(decider-system-one): rubric v2 asks risk questions and sends signal meanings`.

---

## Task 4: Risk floor and its record — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Hard
**Blocked by:** Task 3

**Files:**
- Create: `packages/decider-system-one/src/domain/risk-floor.ts`, `risk-floor.test.ts`
- Modify: `domain/records.ts`, `domain/session-choice.ts`
- Modify: `server/types.ts`, `server/session-record.ts`, `server/effort-record.ts`, `server/effort-decision.ts`, `server/effort-decision.test.ts`, `server/session-decision.test.ts`
- Modify: `store/parse-stored.ts`, `testing/store-contract.ts`

**Interfaces:**
- Consumes: `RiskSignal`, `knownSignals` (Task 1); `SESSION_RUBRIC.riskThreshold` (Task 3); `SessionDecision.riskProbabilities` (Task 2).
- Produces: `RiskBlock`, `riskFloor`, `EffortChoiceData.risk`, `EffortChoice.risk`, `riskJson`.

- [ ] **Step 1 (floor tests):** `risk-floor.test.ts`, one test per name: "Signal floors a low answer" (`low`, signal → `high`, floor `{from:"low",cause:"signal"}`); "Confident risk answer floors" (`medium`, irreversible 0.85 → `high`, `answer`); "Answer at the threshold does not floor" (security 0.7 → `medium`, no floor); "Floor cause from both" (`low`, signal, security 0.9 → `signal-and-answer`); "Higher level is kept" (`xhigh` stays, no floor); "High not offered" (offered `low,medium,xhigh`, signal, `low` → `xhigh`); "no floor when not raised" (offered `low,medium`, signal, `medium` → `medium`, no floor; and `high`, signal → `high`, no floor); "Block without a floor" (no signal, both 0.2, `medium` → block `{signals:[],probabilities:{irreversible:0.2,security:0.2},threshold:0.7}`).
- [ ] **Step 2:** Run → FAIL; implement `riskFloor`; → PASS.
- [ ] **Step 3 (session decision):** In `session-decision.test.ts`: "Risk floor is not a rule" (signal, answer effort `low` without probabilities → effort `high`, rules thunk not called); "No rule after a valid answer" keeps passing with no signal; "Record keeps the risk data" (probabilities mapping to `medium`, irreversible 0.4, security 0.1, signal → record `effort.level` `high`, `effort.risk` as in the spec, `effort.score` the pre-floor score); "Floor after the cut points" (score 0.3, `standard` seed, signal → `high`, score 0.3 recorded); "Copy fix stays low" (no signal, both 0.05, `low` → `low`); "Rules after an empty tier hold no risk block" (`allowTierDown` off, empty tier → entry `rules`, `answeredBy`, no `effort.risk`); "Risk answer out of range is invalid" (entry A `risk:security` 1.4 through the scripted transport → failed, B decides); rubric version 2 recorded (update "Rules decision keeps the rubric version" expectation to 2). Update existing `toEqual` expectations on answered `record.effort` to include the risk block.
- [ ] **Step 4:** Run → FAIL; in `chooseSession` apply `riskFloor` after `effortAtCreation` (signals `knownSignals(decodeDeciderContext(request.context).riskSignals)`, probabilities `answer.riskProbabilities`, threshold `SESSION_RUBRIC.riskThreshold`) and put the block in `EffortChoiceData.risk`; in `session-record.ts` add the block in `answeredDraft` only (not in the shared `effortBlock`, so `rulesDraft` stays without it); → PASS.
- [ ] **Step 5 (effort decision):** In `effort-decision.test.ts`: "Floor on an effort re-decision" (current `high`, signal, score maps to `low` past the margin → level `high`, `noop` true, record `effort.level` `high`, floor `{from:"low",cause:"signal"}`); no signal, same score → `low`; "Answer floor is not carried to re-decisions" (no signal, score maps to `medium` past the margin from `high` → `medium`); lowering check keeps `high` with a signal → `noop` true, no floor; every entry failed → kept, no risk block; fixed round-5 → no risk block. Run → FAIL; in `askBatch` apply `riskFloor` (signals `knownSignals(ctx.riskSignals)`, no probabilities) to `mapped.level` before building `EffortChoice`, so `level` and `noop = floored === ctx.current` use the floored level; carry `risk` in `EffortChoice` and write it in `effort-record.ts` `answeredDraft`; `outcomeOfRecord` ignores it; → PASS.
- [ ] **Step 6 (store):** In `testing/store-contract.ts`: a session and an effort record with `effort.risk` (with and without `floor`) round-trip equal; a record without it reads back without `risk`. Run memory + SQLite store tests → FAIL on SQLite (valibot strips the key); add `risk: v.exactOptional(riskJson)` to `effortJson`; → PASS.
- [ ] **Step 7:** `bun test packages/decider-system-one` and `bun run typecheck` → PASS.
- [ ] **Step 8:** Commit `feat(decider-system-one): floor risky effort at high and record the risk block`.

---

## Task 5: Session risk signals in the pool — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Normal
**Blocked by:** Task 1, Task 4

**Files:**
- Create: `packages/session-pool/src/server/risk-signals.ts`, `risk-signals.test.ts`
- Modify: `packages/session-pool/src/server/deps.ts`, `launch-decision.ts`, `effort-ask.ts`, `src/testing/testbed.ts`
- Test: `packages/session-pool/src/server/launch.test.ts`, `milestones.test.ts`

**Interfaces:**
- Consumes: `riskSignalsOf`, `RiskSignal` (Task 1); the floor (Task 4) through `DecisionContext.riskSignals`.
- Produces: `SessionPoolDeps.riskFiles`, `sessionRiskSignals`, `withRisk`. Testbed option `riskFiles?: SessionPoolDeps["riskFiles"]` (default `async () => []`).

- [ ] **Step 1:** `risk-signals.test.ts`: "Implementer signals from its files" (implementer work files `["db/migrations/004.sql"]` → `["migration"]`, `riskFiles` not called); main session of a change, `riskFiles` → `["db/migrations/002_add.ts"]` → `["migration"]`; → `[]` gives `[]`; "Failed unit read does not block" (`riskFiles` rejects → `[]`, one `warn` with the session id); Shaping, scout, reviewer → `[]` without calling `riskFiles`; `withRisk(work, [])` returns the same `work` object (also when `work.risky` is `true`), `withRisk(work, ["migration"]).risky === true`. Run → FAIL; implement; → PASS.
- [ ] **Step 2:** In `launch.test.ts`: "Launch sends the derived signal" (main session, testbed `riskFiles` returns a migration file → the context the scripted decider receives decodes to `riskSignals ["migration"]` and `facts.risky` true); "Main session before a plan" (`[]` → none); "Rules fallback sees the risk" (implementer difficulty `low` with a migration file, scripted decider fails → effort `high`, rule `risk-floor` through `decideSessionByRules`); "Failed unit read does not block" (launch still decided). Run → FAIL; in `decideLaunch` compute `signals = await sessionRiskSignals(core, r)` once and pass `withRisk(r.work, signals)` as the work for both `request()` (facts) and the rules thunk, and `signals` as `ctx.riskSignals` (no extra logic inside `decideAmong`); → PASS.
- [ ] **Step 3:** In `milestones.test.ts`: "Re-decision sees the plan written after Start" (`riskFiles` returns `[]` at launch, then a migration file; the phase milestone's effort context decodes to `riskSignals ["migration"]`); "Failed unit read on a re-decision" (rejects → decided with none, warning). Run → FAIL; in `askEffort` set `riskSignals: await sessionRiskSignals(core, rec)`; → PASS.
- [ ] **Step 4:** `bun test packages/session-pool` → PASS.
- [ ] **Step 5:** Commit `feat(session-pool): send each session's derived risk signals to the decider`.

---

## Task 6: Composition and acceptance — implements 6

**Covers:** 6.1, 6.2, 6.3
**Difficulty:** Normal
**Blocked by:** Task 5

**Files:**
- Modify: `apps/web/src/lib/server/composition/wire-sessions.ts`
- Modify: `tests/web/support/sessions.ts` (helpers `seedInlineUnit` and `systemOneAnswer`)
- Test: `tests/web/composition/sessions.test.ts`

**Interfaces:** Consumes `SessionPoolDeps.riskFiles` (Task 5). Produces `riskFilesOf(units)`: `change` → `units(id)` filtered `!u.dropped && u.classification.buildMode === "inline"`, flat-mapped `u.contract.files`; `shaping` → `[]`. Wired in `poolOf` with `sqliteUnitRepositories(r.resolve(StoreToken))`, as `wire-units.ts:60` already does (no cross-module token).

- [ ] **Step 1 (helpers):** In `tests/web/support/sessions.ts` add `seedInlineUnit(world, changeId, { name, files, buildMode = "inline", dropped = false })`, which writes one `Unit` with `sqliteUnitRepositories(world.store).putUnits([...])` (minimal fields: id, changeId, name, position 0, contract `{covers:[],scenarios:[],files,depends:[],verify:"bun test"}`, classification `{difficulty:"low",tags:[],buildMode,buildModeBy:"user"}`, digest `"d"`, dropped, budgetFrom 0); `riskFiles` reads units only and the unit tables declare no foreign key (checked: `packages/units/src/store` has none), so no plan row is needed; if a later schema adds one, write a `UnitPlan` row first with `savePlan`. Add `systemOneAnswer({ model, effortProbabilities, risk })`, which returns a `Response` with the System One `answers` body for `tier` (score), `model` (choice), `effort` (score probabilities by level index), `risk:irreversible` and `risk:security` (noul).
- [ ] **Step 2 (tests):** In `sessions.test.ts`, with a decider entry whose transport returns `systemOneAnswer` with all effort mass on `low` and both risks 0.05: "Acceptance: migration unit is never below high" (`startChange`, then `seedInlineUnit` with `db/migrations/002_add.ts` before the main session launches; the stored main session's effort is `high`); "Subagent units are not counted" and "Dropped unit is not counted" (same with `buildMode: "subagent"`, or `dropped: true` → effort `low`); "Acceptance: copy fix can be low" (no unit → effort `low`). Run → FAIL.
- [ ] **Step 3:** Implement `riskFilesOf` in `wire-sessions.ts` and pass it in `poolOf`.
- [ ] **Step 4:** `bun test tests/web/composition/sessions.test.ts` → PASS.
- [ ] **Step 5:** `bun run check` → every step green.
- [ ] **Step 6:** Commit `feat(web): wire inline unit files into the session risk signals`.

---

## Scenario → test

**decider-rules**
- Migration path, SQL file, Signal listed once, No signal, Same test as the data tag, Meaning of migration → `packages/decider/src/rules/risk.test.ts` (Task 1)

**domain-contracts**
- Session answer carries risk probabilities, Invalid session probabilities are invalid (risk cases) → `packages/contracts/src/ports/decider/validate.test.ts` (Task 2)
- Fake returns the risk probabilities → `packages/contracts/src/ports/decider/fake.test.ts` (Task 2)
- Valid session answer is returned, Build-mode answer is returned, Scoring answer is returned, Scoring carries the cache-breaking trait, Effort answer carries probabilities, Fake returns the probabilities, Session answer carries probabilities, Fake returns the session probabilities, Fake keeps the brief of a session request, Answer naming an unoffered model is invalid, Answer naming an unoffered effort is invalid, Out-of-set values are invalid, Incomplete scoring is invalid, Invalid probabilities are invalid, Timeout is a value → existing tests in `packages/contracts/src/ports/decider/*.test.ts`, unchanged

**decider-system-one**
- Version 1 is kept in the fingerprints, Version 2 keeps the levels, Rubric version 2 risk anchors, Instruction names what the decider can read, Rubric version 1 anchors, Tier and effort are Score questions → `domain/rubric.test.ts` and `domain/wire.test.ts` (Task 3)
- Three questions are asked, Risk questions are asked too, Signals are sent with their meaning, not their paths, Unknown signal name is dropped, Effort request carries signals and no risk question, Risk answers are read, Absent risk answer is accepted, Levels are anchored and ordered, Only offered levels are sent → `domain/wire.test.ts` (Task 3)
- Signal floors a low answer, Confident risk answer floors, Answer at the threshold does not floor, Higher level is kept, High not offered, Floor cause from both, Block without a floor → `domain/risk-floor.test.ts` (Task 4 Step 1)
- Risk floor is not a rule, No rule after a valid answer, Record keeps the risk data, Copy fix stays low, Rules after an empty tier hold no risk block, Risk answer out of range is invalid, Record keeps the rubric version and brief length → `server/session-decision.test.ts` (Task 4 Step 3)
- Floor on an effort re-decision, Answer floor is not carried to re-decisions → `server/effort-decision.test.ts` (Task 4 Step 5)
- Older records read without risk data → `testing/store-contract.ts` via memory and SQLite store tests (Task 4 Step 6)
- Timeout falls through to the next entry, All entries fail, No entry enabled, Unoffered model is rejected, Unoffered effort is rejected, Offered efforts end at xhigh, Candidates pass through unchanged, Independence setting is sent as context, Context without the setting reads as off, Answer naming the implementer's model stays final, Probabilities are read from the answer, Brief and facts reach the entry, No brief is sent as null, Files are capped, Fix round sent in words, Target mix is not sent, Effort request carries the batch, Trigger text and count are bounded, Decision recorded and published, Rules decision is published, Effort record keeps the data for tuning, Records keep mode, role and milestone kind, Records keep mode, role and trigger kinds, Stored milestone becomes a trigger, Decisions of a mode in one query, Failing bus does not fail the decision, Event without a tier move, Record without a brief → existing tests in `packages/decider-system-one/src/{domain,server,store}`, unchanged

**decider-tier-scoring**
- Floor after the cut points, Rules decision keeps the rubric version (now 2) → `server/session-decision.test.ts` (Task 4 Step 3)
- Same mapping as a re-decision, Edited effort cut point is used at creation, Effort without probabilities, Record keeps the tuning data → existing tests in `server/session-decision.test.ts` (expectations gain the risk block where answered)

**session-pool**
- Implementer signals from its files, Failed unit read does not block → `server/risk-signals.test.ts` (Task 5 Step 1) and `server/launch.test.ts` (Task 5 Step 2)
- Launch sends the derived signal, Main session before a plan, Rules fallback sees the risk → `server/launch.test.ts` (Task 5 Step 2)
- Re-decision sees the plan written after Start, Failed unit read on a re-decision → `server/milestones.test.ts` (Task 5 Step 3)
- Subagent units are not counted, Dropped unit is not counted → `tests/web/composition/sessions.test.ts` (Task 6)
- Decider picks the model, Decision is linked to the session, Every decider fails, No candidate keeps the session pending, Effort is clamped, Unknown agent is not offered for a reviewer, Only unknown agents keep a reviewer pending, Unknown agent still serves writing roles, Next decision uses the changed independence setting, Failed setting read counts as off, Rules fallback honours the setting, Launch request carries the brief and facts, Launch without a brief → existing tests in `packages/session-pool/src/server/launch.test.ts`, unchanged

**Issue #183 acceptance** → `tests/web/composition/sessions.test.ts` "Acceptance: migration unit is never below high", "Acceptance: copy fix can be low" (Task 6)
