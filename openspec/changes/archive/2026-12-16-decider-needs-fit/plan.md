# decider-needs-fit Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Give the decider complete facts and the selection criteria for choosing the model inside the tier: each candidate's score source, own efforts and fit, the tag meanings, and a rubric `model` question with the mode's policy, under rubric version 2.

**Architecture:** `ModelCandidate` (contracts) gains two optional facts that `model-pools` and `session-pool` fill. `decider-system-one`'s rubric (`domain/rubric.ts`) gains the model instruction, mode policies and tag meanings as data (version 2), and the wire (`domain/wire.ts`) renders them with each candidate's `fit` from `@livespec/decider`. Reading the answer and choosing the model inside the tier (`session-choice.ts`) are unchanged.

**Tech Stack:** TypeScript, Bun (`bun test`), the System One wire (Choice and Score questions).

## Global Constraints

- The decider's valid answer stays final; `fit` is a fact, never a filter, rank or replacement; candidates keep their given order.
- `reviewerIndependence` and the implementer's model are context only.
- `@livespec/decider` rules, the decision record, the store schema and `session-choice.ts` do not change.
- Efforts sent to a decider are restricted to `low`, `medium`, `high`, `xhigh`, in rank order (`offerableEfforts`).
- The `decider-system-one` domain imports only `@livespec/contracts`, `@livespec/decider` and relative modules, and stays pure (guard test).
- Bun only; exact versions; no new dependency; English for code and comments; TDD (failing test first).

## Review Focus

- A candidate with no scores at all → `fit` 0 and `strongest` `[]`, never a crash (Task 3, test "Option describes the candidate" adds an empty-scores case).
- A candidate whose model supports only `max` → `efforts` `[]` in the state, not `null` (Task 3, "Candidate facts are sent" adds the case).
- Strongest tags ignore operating traits even when they score highest (`speed` 1 in "Option describes the candidate").
- An empty needs profile → every `fit` 0, request still valid (Task 3, "Unknown facts are sent as null" asserts `fit` 0 with `needs: []`).
- The model answer is still read against candidate ids after the option descriptions change (Task 3, existing `fromAnswers` session tests keep passing).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `ModelCandidate` (`@livespec/contracts`, `ports/decider/port.ts`) | modified | `{ model: ModelRef; tier: ModelTier; scores: Readonly<Partial<Record<Scored, number>>>; costPerMTokens?: number; scoresSource?: "user" \| "decider"; efforts?: readonly Effort[] }` | no (internal workspace port) |
| `RUBRIC_VERSION` (`decider-system-one/src/domain/rubric.ts`) | modified | `2` | no |
| `SessionRubric` (same file) | modified | adds `modelInstruction: Instruction; modePolicies: Readonly<Record<ProjectMode, string>>; tags: Readonly<Record<Scored, string>>` to the existing fields | no |
| System One session wire `state.tags` | new | `Record<Scored, string>`, the rubric `tags` | no (sent to decider entries) |
| System One session wire candidate state | modified | `{ id: string; tier: ModelTier; scores; costPerMTokens?: number; scoresSource: "user" \| "decider" \| null; fit: number; efforts: readonly Effort[] \| null }` | no |
| System One session wire `questions.model` | modified | `{ type: "choice"; instructions: Instruction & { policy: string }; criteria: Record<candidateId, { tier: ModelTier; costPerMTokens: number \| null; fit: number; strongest: readonly CapabilityTag[] }> }` | no |

---

## Task 1: Candidate facts in the contract and the pool — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/ports/decider/port.ts`
- Modify: `packages/model-pools/src/server/pools/candidates.ts`
- Modify: `packages/session-pool/src/server/launch-decision.ts`
- Test: `packages/model-pools/src/server/model-pools.test.ts`, `packages/session-pool/src/server/launch.test.ts`

**Interfaces:**
- Produces: `ModelCandidate.scoresSource?`, `ModelCandidate.efforts?` (Contracts).

- [ ] **Step 1:** Add the two optional fields to `ModelCandidate` (Contracts). Run `bun run typecheck`; expected: pass.
- [ ] **Step 2:** Failing test in `model-pools.test.ts` › `describe("candidates")`: `test("Score source is listed")`. Three ready models (`agentChecked` + `ready`); `m/user` edited with `{ scores: { data: 0.9 } }` (user source, `validate-model-edit.ts:45`), `m/decider` given `c.pools.applyScoring(ref("m/decider"), { tier: "deep", scores: <a full local Scored record>, reason: "r" })` (the `scoring()` helpers of other describes are out of scope; define a local `ModelScoring`), `m/none` untouched. `ScoreSource` in `model-pools/src/domain/values.ts` is `"decider" | "user"`, matching the contract literal. Assert their candidates' `scoresSource` are `"user"`, `"decider"`, and the third has no `scoresSource` property.
- [ ] **Step 3:** Run `bun test packages/model-pools/src/server/model-pools.test.ts -t "Score source"`; expected: FAIL.
- [ ] **Step 4:** In `toCandidate`, spread `scoresSource` when `m.scoresSource !== undefined`.
- [ ] **Step 5:** Run the test; expected: PASS.
- [ ] **Step 6:** Failing test in `launch.test.ts`: `test("Each candidate carries its own efforts")`. `createBed({ models: [{ id: "model-a", levels: ["low", "high"] }, { id: "model-b", levels: ["medium", "xhigh"] }] })`, open a scout, wait idle. Assert `bed.decider.requests[0].candidates` map to `[["low","high"], ["medium","xhigh"]]` by `efforts`, and `toSorted` `offeredEfforts` equals `["high","low","medium","xhigh"]`.
- [ ] **Step 7:** Run `bun test packages/session-pool/src/server/launch.test.ts -t "own efforts"`; expected: FAIL.
- [ ] **Step 8:** In `request()`, pass `candidates` as they are (drop the `efforts` strip).
- [ ] **Step 9:** Run both test files; expected: PASS.
- [ ] **Step 10:** Commit: `feat(decider): candidates carry their score source and efforts`. (`RuleCandidate` in `decider/src/rules/candidate.ts` stays as is: it is in the rules package, which this change does not touch.)

---

## Task 2: Rubric version 2 — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/decider-system-one/src/domain/rubric.ts`
- Modify: `packages/decider-system-one/src/domain/rubric.test.ts`
- Modify only if a test fails because it asserts version 1 as the current one; the known example value `testing/store-contract.ts:378` (`rubricVersion: 1`) stays as is, and `testing/tuning-records.ts` already defaults to `RUBRIC_VERSION`.

**Interfaces:**
- Produces: `RUBRIC_VERSION = 2`; `SESSION_RUBRIC.modelInstruction`, `SESSION_RUBRIC.modePolicies`, `SESSION_RUBRIC.tags` (Contracts).

- [ ] **Step 1:** Failing tests in `rubric.test.ts`:
  - Replace the existing `"version is 1"` test (`rubric.test.ts:26`) with `"version is 2"`: `RUBRIC_VERSION` and `SESSION_RUBRIC.version` are 2.
  - `"tag meanings cover every tag and trait"`: `Object.keys(SESSION_RUBRIC.tags).toSorted()` equals `[...CAPABILITY_TAGS, ...OPERATING_TRAITS].toSorted()`; `tags.data` is `"schemas, migrations, data transformation"`.
  - `"mode policies"`: `modePolicies` equals `{ budget: "the cheapest candidate whose fit covers the work's needs", standard: "the best fit; between close fits, the cheaper", premium: "the best fit, whatever the cost" }`.
  - `"model instruction"`: `inspect` equals ``["`work`", "`facts`", "`workProfile`", "`candidates`", "`tags`"]``; `focus` contains `workProfile.needs`, `` `work` ``, `` `tags` ``, `within each tier`, `implementerModel`, `reviewerIndependence` and `not a rule`.
  - Keep the "level what texts" test unchanged (anchors unchanged).
- [ ] **Step 2:** Run `bun test packages/decider-system-one/src/domain/rubric.test.ts`; expected: FAIL.
- [ ] **Step 3:** In `rubric.ts`: `RUBRIC_VERSION = 2`; extend `SessionRubric` (Contracts); add data:
  - `modelInstruction`: question `"Which candidate fits this work best?"`, `inspect` as tested, `focus` as design D3.
  - `modePolicies` as tested.
  - `tags`: capability tags from the `20-agents.md` table (`investigation`: read unfamiliar code, trace behavior, find where things live; `specification`: requirements, WHEN/THEN scenarios, interfaces and data models; `planning`: small independent units, each with one Verify; `writing`: proposals, durable docs, PR descriptions, briefings; `verification`: check a claim against evidence, refute when wrong; `backend`: server, domain, APIs; `frontend`: UI components, state, styling, accessibility; `data`: schemas, migrations, data transformation; `infrastructure`: build, CI, packaging, shell and system integration; `testing`: tests that fail first and prove the behavior; `debugging`: find the cause of a failure; `code-review`: defects, scope violations, lowered standards in a diff; `security-review`: vulnerabilities and unsafe patterns; `ui-design`: visual and interaction judgement) and traits per design D1.
- [ ] **Step 4:** Run the test; the fingerprint test fails with the new hash. Add `2: "<new hash>"` to `FINGERPRINTS`, keeping entry 1.
- [ ] **Step 5:** Run `bun test packages/decider-system-one`; if a test fails because it asserts version 1 as the *current* version, switch it to `RUBRIC_VERSION`; keep explicit version 1 values used as examples.
- [ ] **Step 6:** Run `bun test packages/decider-system-one`; expected: PASS.
- [ ] **Step 7:** Commit: `feat(decider-system-one): rubric version 2 with model instruction, mode policies and tag meanings`.

---

## Task 3: Session wire: candidate facts, tag meanings, model question — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Normal
**Blocked by:** Task 1, Task 2

**Files:**
- Modify: `packages/decider-system-one/src/domain/wire.ts`
- Create: `packages/decider-system-one/src/domain/candidate-facts.ts` (one responsibility: the facts of a candidate — state and strongest tags)
- Create: `packages/decider-system-one/src/domain/model-question.ts` (one responsibility: the `model` question — instruction with policy and option descriptions)
- Modify: `packages/decider-system-one/src/testing/service-kit.ts` (optional `port` override in `KitOptions`)
- Test: `packages/decider-system-one/src/domain/wire.test.ts`, `packages/decider-system-one/src/domain/candidate-facts.test.ts`, create `packages/decider-system-one/src/server/system-one-session.test.ts`

**Interfaces:**
- Consumes: `ModelCandidate` (Task 1); `SESSION_RUBRIC.modelInstruction`, `.modePolicies`, `.tags` (Task 2); `fit` from `@livespec/decider`; `offerableEfforts` from `./offered.ts`.
- Produces: in `candidate-facts.ts`, `candidateState(c: ModelCandidate, needs: readonly TagNeed[])` and `strongestTags(scores: ModelCandidate["scores"]): readonly CapabilityTag[]`; in `model-question.ts`, `type ModelOption = { tier: ModelTier; costPerMTokens: number | null; fit: number; strongest: readonly CapabilityTag[] }`, `type ModelQuestion = { type: "choice"; instructions: Instruction & { policy: string }; criteria: Readonly<Record<string, ModelOption>> }` and `modelQuestion(r: SessionDecisionRequest): ModelQuestion`. `wire.ts` adds `ModelQuestion` to the `Question` union; `ChoiceQuestion` (effort, build mode, scoring) is unchanged.

- [ ] **Step 1:** Failing tests in `candidate-facts.test.ts` for `strongestTags` (operating traits ignored, ties in `CAPABILITY_TAGS` order, scores of 0 dropped, at most 3, `{}` gives `[]`) and in `wire.test.ts` (scenario names as test names):
  - "Candidates pass through unchanged": update the existing state test; first candidate equals `{ id: "agent-a/m-a", tier: "broad", scores: { backend: 0.8 }, costPerMTokens: 3, scoresSource: null, fit: 0.8, efforts: null }`.
  - "Candidate facts are sent": needs `backend` core + `speed` useful; candidate scores `{ backend: 0.9, speed: 0.3 }`, `scoresSource: "user"`, cost 6, efforts `["low","high","xhigh","max"]` → state `scoresSource: "user"`, `costPerMTokens: 6`, `fit: 0.7`, `efforts: ["low","high","xhigh"]`; plus a candidate with efforts `["max"]` → `efforts: []`.
  - "Unknown facts are sent as null": no source, no efforts, `needs: []` → `scoresSource: null`, `efforts: null`, `fit: 0`.
  - "Fit does not reorder the candidates": A fit 0.4 before B fit 0.9 → `state.candidates` ids and `Object.keys(questions.model.criteria)` are `[A, B]`.
  - "Tag meanings are sent": `state.tags` equals `SESSION_RUBRIC.tags`.
  - "Three questions are asked": `Object.keys(questions).toSorted()` equals `["effort","model","tier"]`.
  - "Model question is structured": `questions.model.instructions` equals `{ ...SESSION_RUBRIC.modelInstruction, policy: SESSION_RUBRIC.modePolicies.standard }`.
  - "Policy follows the mode": for each of `budget`, `standard`, `premium`, `policy` equals `SESSION_RUBRIC.modePolicies[mode]`.
  - "Option describes the candidate": `broad`, cost 6, needs `data` core and `frontend` core so that fit is computed from the needs as 0.74 (`data` 0.98, `frontend` 0.5), scores `{ data: 0.98, backend: 0.8, testing: 0.8, frontend: 0.5, speed: 1 }` → criterion `{ tier: "broad", costPerMTokens: 6, fit: 0.74, strongest: ["data","backend","testing"] }`; a candidate with `scores: {}` → `strongest: []`, `fit: 0`.
  - "Unknown cost": candidate without cost → state has no `costPerMTokens`, criterion `costPerMTokens: null`.
- [ ] **Step 2:** Run `bun test packages/decider-system-one/src/domain/wire.test.ts`; expected: FAIL.
- [ ] **Step 3:** Implement `candidate-facts.ts` and `model-question.ts` (Interfaces). `strongestTags`: entries of `CAPABILITY_TAGS` with score > 0, sorted by score descending then `CAPABILITY_TAGS` index, first 3. `candidateState` keeps `costPerMTokens` absent when unknown, `scoresSource ?? null`, `efforts === undefined ? null : offerableEfforts(efforts)`, `fit(c.scores, needs)`.
- [ ] **Step 4:** In `wire.ts`: `sessionWire` uses `candidateState(c, r.needs)` and adds `tags: SESSION_RUBRIC.tags`; `scoreQuestions` uses `modelQuestion(r)`; remove the old local `candidateState` and the now-unused imports (`ModelCandidate`), or lint fails.
- [ ] **Step 5:** Run `bun test packages/decider-system-one/src/domain`; expected: PASS (existing `fromAnswers` session tests still pass).
- [ ] **Step 6:** Acceptance test (it pins #182's migration case; it may pass at once since Steps 1–5 built the facts). Add `port?: (entryId: string) => DeciderPort` to `KitOptions` in `testing/service-kit.ts` (used instead of the `ScriptedDecider` when given). In new `server/system-one-session.test.ts`, `test("Migration brief reaches the entry with the data scores")`:
  - Build `createSystemOneDecider({ entry, env: () => "k", transport, logger })` with a transport that records `init.body` and answers once (pattern of `setup()` in `system-one-client.test.ts:46-70`), and `buildKit({ entryIds: ["A"], port: () => systemOne })`.
  - Request (`sessionRequest` overrides): role `main`, needs `specification` core, brief `{ kind: "change-main", name: "orders-migration", summary: "Add a database migration that splits the orders table" }`, candidates A `{ tier: "broad", scores: { data: 0.3 } }` and B `{ tier: "broad", scores: { data: 0.9 } }`, offered tiers `basic`, `broad`, `deep`, offered efforts `low`, `medium`, `high`, `xhigh`.
  - Answer body: `{ answers: { tier: { type: "score", score: 1, probabilities: { "0": 0.05, "1": 0.65, "2": 0.3 } }, model: { type: "choice", choice: "<B id>", probabilities: { "<A id>": 0.2, "<B id>": 0.8 } }, effort: { type: "score", score: 1, probabilities: { "0": 0.1, "1": 0.6, "2": 0.2, "3": 0.1 } } } }`.
  - The tier answer must land in `broad` under the seeded `standard` cut points: its score 1.25 lies in (1.045, 1.636]. The System One entry is `entryOf("A", 0)` as the kit seeds it, and the test's `env` returns a key for its `keyEnv`.
  - Assert, from `JSON.parse(sentBody).state`: `work` equals the brief, `tags.data` equals `SESSION_RUBRIC.tags.data`, candidates' `scores.data` are 0.3 and 0.9 with `fit` 0 for both (needs hold no `data`); and the decision's model is B.
- [ ] **Step 7:** Run `bun test packages/decider-system-one/src/server/system-one-session.test.ts`; expected: PASS.
- [ ] **Step 8:** Run `bun run check`; expected: every step passes (typecheck, lint, format, test, build).
- [ ] **Step 9:** Commit: `feat(decider-system-one): model question with candidate facts, tag meanings and mode policy`.

---

## Scenario → test

**decider-system-one**
- Offered efforts end at xhigh → `offered.test.ts` "drops max and keeps supported levels" (unchanged) and `wire.test.ts` "Candidate facts are sent" (Task 3, candidate efforts with `max`)
- Candidates pass through unchanged → `wire.test.ts` "Candidates pass through unchanged" (Task 3)
- Candidate facts are sent → `wire.test.ts` (Task 3)
- Unknown facts are sent as null → `wire.test.ts` (Task 3)
- Fit does not reorder the candidates → `wire.test.ts` (Task 3)
- Tag meanings are sent → `wire.test.ts` (Task 3) and `rubric.test.ts` "tag meanings cover every tag and trait" (Task 2)
- Migration brief reaches the entry with the data scores → `system-one-session.test.ts` (Task 3)
- Three questions are asked → `wire.test.ts` (Task 3)
- Independence setting is sent as context → existing `wire.test.ts` test (unchanged)
- Context without the setting reads as off → existing `context.test.ts` (unchanged)
- Answer naming the implementer's model stays final → existing `session-decision.test.ts` (unchanged)
- Probabilities are read from the answer → existing `wire.test.ts` (unchanged)
- Brief and facts reach the entry → existing `wire.test.ts` (unchanged)
- No brief is sent as null → existing `wire.test.ts` (unchanged)
- Files are capped → existing `wire.test.ts` (unchanged)
- Fix round sent in words → existing `wire.test.ts` (unchanged)
- Target mix is not sent → existing `wire.test.ts` "target mix is not sent, risk signals are" (unchanged)
- Effort request carries the batch → existing `wire.test.ts` / `triggers.test.ts` (unchanged)
- Trigger text and count are bounded → existing `triggers.test.ts` (unchanged)
- Tier and effort are Score questions → existing `wire.test.ts` (version from `RUBRIC_VERSION`)
- Model question is structured → `wire.test.ts` (Task 3) and `rubric.test.ts` "model instruction" (Task 2)
- Policy follows the mode → `wire.test.ts` (Task 3) and `rubric.test.ts` "mode policies" (Task 2)
- Option describes the candidate → `wire.test.ts` (Task 3)
- Unknown cost → `wire.test.ts` (Task 3)
- Edit without a version bump fails → `rubric.test.ts` fingerprint test (Task 2)
- Edited tag meaning without a version bump fails → `rubric.test.ts` fingerprint test (Task 2; `tags` is part of the hashed object)
- Rubric version 1 anchors → `rubric.test.ts` "level what texts are the specified ones" (unchanged)
- Levels are anchored and ordered → existing `wire.test.ts` (unchanged)
- Only offered levels are sent → existing `wire.test.ts` (unchanged)

**model-pools**
- Ineligible models are left out → existing `model-pools.test.ts` (unchanged)
- Full shaping limit hides shaping candidates only → existing (unchanged)
- Blended cost → existing (unchanged)
- Score source is listed → `model-pools.test.ts` (Task 1)
- Remaining baseline scenarios of *Candidates for a decision* → existing `model-pools.test.ts` (unchanged)

**session-pool**
- Each candidate carries its own efforts → `launch.test.ts` (Task 1)
- Every baseline scenario of *Session decision* → existing `launch.test.ts` and related tests (unchanged)
