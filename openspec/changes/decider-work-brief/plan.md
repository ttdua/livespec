# Decider Work Brief Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Send a bounded structured work brief and typed work facts with every launch decision, ask `tier` and `effort` as System One Score questions under a versioned anchored rubric, and keep tuning on one rubric scale.

**Architecture:** A pure brief builder and facts mapper in `@livespec/decider`; `session-pool` stores the brief object (JSON) with the session and puts brief and facts into `SessionDecisionRequest`; `decider-system-one` renders them into the System One session state as named JSON blocks, asks `tier` and `effort` as Score questions with rubric levels, reads Score answers back into tier and effort probabilities, records the rubric version and brief length, and filters tuning samples by version. The change main session's opener in `apps/web` builds the change brief.

**Tech Stack:** TypeScript on Bun, `bun test`, Kysely on SQLite (module migrations), valibot row parsing.

## Global Constraints

- Bounds: long text 2000, short text 300 characters, lists 20 items, brief JSON 4000 characters; a cut text ends with `…`, a cut brief holds `truncated: true`. No markdown anywhere in the state.
- Files in work facts: the first 50.
- `RUBRIC_VERSION = 1`; records without a version count as 0.
- Session wire: `state.work` (the brief, `null` when absent), `state.facts`, `state.workProfile`; no `targetMix`; `tier` and `effort` are `score` questions, `model` stays `choice`. Effort wire unchanged.
- Score answers are read by level index probabilities only; the API's `score` field is never used.
- The brief text is never stored in a decision record and never logged.
- Additive migrations only, nullable columns, no backfill.
- `packages/decider/src` and `packages/decider-system-one/src/domain` stay pure (repository guards).
- Bun only; exact versions; no lint suppressions.
- `exactOptionalPropertyTypes` is on: optional fields are set by conditional spread (`...(x === undefined ? {} : { brief: x })`), never assigned `undefined`.
- Out of scope: other readers of the mode's decisions (`creationPairs`, `flipFlopShare`, `rulesFallbackShare`) stay unfiltered by rubric version; the specs name only the tier and effort windows.

## Review Focus

- A brief with only empty fields is `{ kind }`: it is stored and sent as is, telling the decider the kind of work (Task 2, Task 6).
- A brief whose JSON is exactly 4000 characters is left untouched; one above is reduced and marked (Task 2).
- A Score answer with probabilities keyed by numbers instead of strings, or extra indices, is invalid, never silently mapped (Task 3).
- `max` is offered to no decider; the rubric has no `max` criterion and the wire offers only `offerableEfforts` (Task 3).
- Multi-byte text (Vietnamese, emoji) near the bound: the bound counts JavaScript string length and never splits a surrogate pair (Task 2).
- A session opened before the upgrade (no `brief` column value) launches with `brief` absent and `brief_chars` 0 (Task 4, Task 6).
- An effort decision row (no rubric version) never makes a current-version session lose its milestone samples (Task 5).
- A rubric level edit without a version bump is caught by the fingerprint test (Task 3).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `WorkFacts` (`@livespec/contracts`) | new | `{ readonly difficulty?: Difficulty; readonly files?: readonly string[]; readonly fixRound?: number; readonly persona?: "security" \| "ui"; readonly risky?: boolean; readonly priority?: Priority }` | yes |
| `WorkBrief` (`@livespec/contracts`) | new | `({ kind: "change-main"; name?: string; summary?: string; references?: readonly string[]; notes?: readonly string[] } \| { kind: "shaping"; title?: string; sources?: readonly { title: string; body: string }[]; related?: readonly string[] } \| { kind: "implementer"; title?: string; description?: string; acceptance?: readonly string[]; files?: readonly string[]; lastFailure?: string } \| { kind: "reviewer"; persona?: "security" \| "ui"; diff?: { files: Size; lines: Size }; summary?: string } \| { kind: "verifier"; target?: string; scope?: string } \| { kind: "scout"; question?: string; scope?: string }) & { readonly truncated?: true }`, `Size = "small" \| "medium" \| "large"` | yes |
| `SessionDecisionRequest` | modified | adds `readonly brief?: WorkBrief; readonly facts?: WorkFacts` | yes |
| `WorkBriefSource` (`@livespec/decider`) | new | `{ kind: "change-main"; name: string; summary: string; references: readonly string[]; notes: readonly string[] } \| { kind: "shaping"; title: string; sources: readonly { title: string; body: string }[]; related: readonly string[] } \| { kind: "implementer"; title: string; description: string; acceptance: readonly string[]; files: readonly string[]; fixRound: number; lastFailure?: string } \| { kind: "reviewer"; persona?: ReviewerPersona; diff: { files: number; lines: number }; summary: string } \| { kind: "verifier"; target: string; scope: string } \| { kind: "scout"; question: string; scope: string }` | yes |
| `workBrief` | new | `(source: WorkBriefSource) => WorkBrief` | yes |
| `boundWorkBrief` | new | `(brief: WorkBrief) => WorkBrief` | yes |
| `LONG_TEXT_MAX`, `SHORT_TEXT_MAX`, `LIST_MAX`, `WORK_BRIEF_MAX_CHARS` | new | `2000`, `300`, `20`, `4000` | yes |
| `MAX_FACT_FILES` (`@livespec/contracts`, next to `WorkFacts`) | new | `50` | yes |
| `workFactsOf` | new | `(work: Work, priority?: Priority) => WorkFacts` | yes |
| `RUBRIC_VERSION`, `SESSION_RUBRIC` (`decider-system-one/domain/rubric.ts`) | new | `1`; `{ version: 1; tierInstruction: Instruction; effortInstruction: Instruction; tiers: Record<ModelTier, Level>; efforts: Record<"low"\|"medium"\|"high"\|"xhigh", Level> }`, `Instruction = { question: string; inspect: readonly string[]; focus: string }`, `Level = { what: string; not_for: string; examples: readonly string[] }` | no |
| `ScoreQuestion` (`wire.ts`) | new | `{ type: "score"; instructions: Instruction; criteria: readonly Level[] }`; `Question` gains it | no |
| System One session state | modified | `state.workProfile` unchanged (`role`, `phaseKind`, `needs`); new `state.work: WorkBrief \| null`; new `state.facts: { difficulty, files, fixRound, persona, risky, priority }` (deviation, internal wording fix: the table said `attempt`, the spec and the rest of the row say `fixRound`; corrected in Task 3) (each `null` when absent, `files` capped at 50 in the wire, `fixRound` one of `first attempt`, `retry after one failure`, `retry after several failures`); top-level numeric `attempt` unchanged; `state.targetMix` removed | yes (wire) |
| System One session questions | modified | `tier`, `effort`: `ScoreQuestion` with the offered levels in rank order; `model`: Choice as before | yes (wire) |
| `DecisionRecord` | modified | adds `readonly rubricVersion?: number; readonly briefChars?: number` | no |
| `decider_decisions` table | modified | `rubric_version integer null`, `brief_chars integer null` (migration `202612240000_deciders_rubric_columns`) | no |
| `OpenSessionRequest` (`@livespec/session-pool/server`) | modified | adds `readonly brief?: WorkBrief` | yes |
| `SessionRecord` | modified | adds `readonly brief?: WorkBrief` | no |
| `sessions` table | modified | `brief text null`, JSON of `WorkBrief` (migration `202612240000_sessions_brief`) | no |

---

## Task 1: Contract types — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/ports/decider/port.ts` (the package entry already re-exports it with `export *`)
- Test: `packages/contracts/src/ports/decider/fake.test.ts`

**Interfaces:**
- Produces: `WorkBrief`, `WorkFacts`, `MAX_FACT_FILES`, `SessionDecisionRequest.brief`, `SessionDecisionRequest.facts`.

- [ ] **Step 1:** Write test `"Fake keeps the brief of a session request"`: arrange `ScriptedDecider` with a session answer, call `decideSession({ ...req, brief: { kind: "scout", question: "Q" }, facts: { difficulty: "high", files: ["a.ts"] } })`; expect `decider.requests[0]` to equal the request with that brief and facts.
- [ ] **Step 2:** Run `bun test packages/contracts/src/ports/decider` → FAIL (type error on `brief`).
- [ ] **Step 3:** Add `WorkBrief`, `WorkFacts`, `MAX_FACT_FILES` and the two optional fields per Contracts.
- [ ] **Step 4:** Run the test and `bun run typecheck` → PASS.
- [ ] **Step 5:** Commit `feat(contracts): carry a work brief and work facts on session decision requests`.

---

## Task 2: Brief builder and facts — implements 2

**Covers:** 2.1, 2.2, 2.3
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `packages/decider/src/rules/brief.ts`, `packages/decider/src/rules/brief.test.ts`, `packages/decider/src/rules/facts.ts`, `packages/decider/src/rules/facts.test.ts`
- Modify: `packages/decider/src/index.ts`

**Interfaces:**
- Consumes: `WorkFacts` (Task 1), `Work` (`rules/work.ts`).
- Consumes: `WorkBrief` (Task 1).
- Produces: `WorkBriefSource`, `workBrief`, `boundWorkBrief`, the bound constants, `workFactsOf`.

- [ ] **Step 1:** Write failing tests in `brief.test.ts`, one per scenario of decider-rules: "Change main brief" (`toEqual({ kind: "change-main", name: "add-login", summary: "Add login", references: ["#12"] })`), "Last failure only on a fix round", "Diff size as words" (3 files, 40 lines → `{ files: "small", lines: "small" }`), "Large diff" (30 files, 2000 lines → `large`/`large`), "Mark counts toward the bound", "Long summary is cut" (9000 → 2000 chars ending `…`, `truncated: true`), "Lowest priority dropped first" (1500-char summary + 20 notes of 300 → no `notes`, `truncated: true`, `JSON.stringify(brief).length ≤ 4000`), "Long list keeps its first items" (30 → 20), "Brief within the bounds is unchanged" (`toBe` same object or deep-equal, no `truncated`), "Given brief is bounded". Add: a cut never ends inside a surrogate pair (`"😀".repeat(3000)` summary → valid UTF-16); all fields empty → `{ kind }` only.
- [ ] **Step 2:** Run `bun test packages/decider/src/rules/brief.test.ts` → FAIL.
- [ ] **Step 3:** Implement `workBrief` (map source fields, drop empty, diff numbers to words, `lastFailure` only when `fixRound ≥ 1`, then `boundWorkBrief`). `boundWorkBrief`: cut each text to its bound (step back one code unit after a high surrogate, then append `…` within the bound), cap lists to 20; then while `JSON.stringify({ ...brief, truncated: true }).length > 4000` drop the last present field in the kind's priority order (the table in decider-rules › "Work brief"); set `truncated: true` when anything changed, otherwise return the input unchanged.
- [ ] **Step 4:** Write failing tests in `facts.test.ts`: implementer with 80 files, difficulty `high`, fix round 2, risky → facts with the first 50 files, `high`, `2`, `true`; reviewer persona `security` → `persona: "security"`; fix round 0 / 1 / 3 → `fixRound` 0 / 1 / 3 (the wire turns it into words); main work + priority `urgent` → `{ priority: "urgent" }` and no other keys.
- [ ] **Step 5:** Implement `workFactsOf` with an exhaustive switch on `work.kind` (use `rules/exhaustive.ts`).
- [ ] **Step 6:** Run `bun test packages/decider` (includes the purity guard in `tests/repo`) → PASS; `bun run lint`.
- [ ] **Step 7:** Commit `feat(decider): build a bounded structured work brief and work facts`.

---

## Task 3: Rubric, Score questions and session wire — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4, 3.5
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `packages/decider-system-one/src/domain/rubric.ts`, `packages/decider-system-one/src/domain/rubric.test.ts`
- Modify: `packages/decider-system-one/src/domain/wire.ts`, `packages/decider-system-one/src/domain/wire.test.ts`, `packages/decider-system-one/src/server/requests.ts` (only if a test shows brief/facts dropped)

**Interfaces:**
- Consumes: `SessionDecisionRequest.brief`, `.facts`, `WorkBrief` (Task 1).
- Produces: `RUBRIC_VERSION`, `SESSION_RUBRIC`, `ScoreQuestion`.

- [ ] **Step 1:** Write failing `rubric.test.ts`: version is 1; each tier and effort level's `what` equals decider-system-one › "Session rubric levels" verbatim; every level has non-empty `not_for` and at least one `examples` entry; `tierInstruction.inspect` and `effortInstruction.inspect` are `` ["`work`", "`facts`", "`workProfile`"] ``; each `focus` states its axis (tier: capability; effort: care) and "absolute terms".
- [ ] **Step 2:** Implement `rubric.ts` (pure data, types only from `@livespec/contracts`); write `not_for` and `examples` per level so neighbouring levels contrast (for example `deep.not_for`: "a feature with a clear precedent in the repository"); run → PASS.
- [ ] **Step 3:** Add the fingerprint test: `createHash("sha256")` of `JSON.stringify(SESSION_RUBRIC)` must equal `FINGERPRINTS[RUBRIC_VERSION]` (`FINGERPRINTS: Record<number, string>` in the test, entries kept for every past version); pin the hash of the rubric just written; run → PASS.
- [ ] **Step 4:** Replace the existing `targetMix` assertion of the session state in `wire.test.ts` (around line 99) and the session `choice` question assertions for `tier`/`effort`, then write failing cases under `toQuestions("session", …)`: "Brief and facts reach the entry" (`state.work` is the brief, `state.facts.difficulty` `high`), "No brief is sent as null", "Files are capped" (80 → 50 in `state.facts.files`), "Fix round sent in words" (fix round 2 → `facts.fixRound: "retry after several failures"`; 0 → `first attempt`, 1 → `retry after one failure`), "Target mix is not sent" (no `targetMix`; `riskSignals` present), "Tier and effort are Score questions" (`type: "score"`, instructions from the rubric; `model.type` `choice`), "Levels are anchored and ordered", "Only offered levels are sent" (efforts `low`, `high`, `xhigh` → three level objects in that order; frontier on → last tier level is `frontier`); effort wire still has `targetMix` and a `choice` question.
- [ ] **Step 5:** Update `sessionWire`: state blocks per Contracts, `facts.files` cut to the first 50 here (`MAX_FACT_FILES` from `@livespec/contracts`, also used by `workFactsOf`); `tier` levels `r.offeredTiers` sorted by tier rank, `effort` levels `offerableEfforts(r.offeredEfforts)` sorted by effort rank, each mapped to its `SESSION_RUBRIC` level object; keep the sorted option lists for reading the answer.
- [ ] **Step 6:** Write failing `fromAnswers("session", …)` cases: "Level indices map back to efforts" (sent `low`, `high`, `xhigh`; answer `{ type: "score", score: 1.2, probabilities: { "0": 0.1, "1": 0.6, "2": 0.3 } }` → `effortProbabilities` `{ low: 0.1, high: 0.6, xhigh: 0.3 }`, effort `high`), tie → first level, "Missing level index is invalid", an extra index or a value outside [0,1] is invalid, a `choice`-typed answer to `tier` is invalid; a Score answer without probabilities is invalid; "Absent tier answer is accepted"; "Single offered effort is not asked" (offered `high` only → no `effort` question, decision effort `high`, `effortProbabilities` `{ high: 1 }`); the API `score` value never changes the result (same probabilities with `score: 0` give the same decision).
- [ ] **Step 7:** Implement `readScore(answers, key, levels): Result<{ choice: string; probabilities: Record<string, number> }, Invalid>` in `wire.ts` and use it in `sessionFrom` for `tier` and `effort` (`model` keeps `readChoice`; absent `tier` stays accepted; a one-level question is filled without reading an answer); update the session answer fixtures and assertions in `wire.test.ts` (around lines 69–81, 99, 181–182, 232) to Score answers.
- [ ] **Step 8:** Run `bun test packages/decider-system-one` → PASS (existing "Offered efforts end at xhigh", "Candidates pass through unchanged", "Probabilities are read from the answer" with Score answers, still green).
- [ ] **Step 9:** Commit `feat(decider-system-one): ask tier and effort as Score questions with the work brief`.

---

## Task 4: Records keep rubric version and brief length — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Normal
**Blocked by:** Task 3

**Files:**
- Modify: `packages/decider-system-one/src/domain/records.ts`, `src/store/migrations.ts`, `src/store/schema.ts`, `src/store/rows.ts`, `src/store/parse-stored.ts`, `src/server/session-record.ts`, `src/server/session-decision.ts` (the memory store keeps records as given and needs no change)
- Test: `src/testing/store-contract.ts` (shared, runs against both stores), `src/store/migrations.test.ts`, `src/server/session-decision.test.ts`

**Interfaces:**
- Consumes: `RUBRIC_VERSION` (Task 3).
- Produces: `DecisionRecord.rubricVersion`, `DecisionRecord.briefChars`.

- [ ] **Step 1:** Failing store contract test: a session record with `rubricVersion: 1, briefChars: 812` round-trips; a row inserted without them reads with both absent. Migration test: `202612240000_deciders_rubric_columns` adds both nullable columns.
- [ ] **Step 2:** Add migration, schema fields, row mapping and parsing (valibot `nullable(number())`).
- [ ] **Step 3:** Failing `session-decision.test.ts`: "Record keeps the rubric version and brief length" (a brief whose `JSON.stringify` is 812 characters → `rubricVersion` 1, `briefChars` 812, and `JSON.stringify(record)` does not contain the brief's summary), "Record without a brief" (`briefChars` 0), "Rules decision keeps the rubric version".
- [ ] **Step 4:** `SessionBase` gains `briefChars`, set to `req.brief === undefined ? 0 : JSON.stringify(req.brief).length` where `base` is built in `session-decision.ts`; `baseDraft` adds `rubricVersion: RUBRIC_VERSION` and `briefChars`.
- [ ] **Step 5:** Run `bun test packages/decider-system-one` → PASS.
- [ ] **Step 6:** Commit `feat(decider-system-one): record the rubric version and brief length of session decisions`.

---

## Task 5: Tuning reads the current rubric only — implements 5

**Covers:** 5.1, 5.2
**Difficulty:** Easy
**Blocked by:** Task 4

**Files:**
- Modify: `packages/decider-system-one/src/domain/tuning/samples.ts`, `packages/decider-system-one/src/testing/tuning-records.ts`
- Test: `packages/decider-system-one/src/domain/tuning/samples.test.ts`

- [ ] **Step 1:** Failing tests: "Older rubric never enters" (80 version-0 + 30 version-1 scored session decisions → 30 tier samples); "Session of an older rubric gives no sample" (session decision without version, scored gate milestone → no effort sample); a version-1 session's milestones (effort records carry no version) still give samples.
- [ ] **Step 2:** `sessionRecord` in `testing/tuning-records.ts` defaults `rubricVersion` to `RUBRIC_VERSION`, with an option to omit it or set another version, so existing tuning tests keep their meaning.
- [ ] **Step 2b:** Filter session decisions by `(r.rubricVersion ?? 0) === RUBRIC_VERSION` in `tierSamples` and where the effort window picks sessions; milestones follow their session.
- [ ] **Step 3:** Run `bun test packages/decider-system-one` (whole package: candidate, step, creation, mix, margin, overview, kit and window tests use the helper) → PASS.
- [ ] **Step 4:** Commit `feat(decider-tuning): take samples only from the current rubric version`.

---

## Task 6: Pool stores, keeps and sends the brief — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4
**Difficulty:** Normal
**Blocked by:** Task 2

**Files:**
- Modify: `packages/session-pool/src/server/deps.ts`, `src/server/open.ts`, `src/server/reopen.ts`, `src/server/launch-decision.ts`, `src/store/records.ts`, `src/store/schema.ts`, `src/store/rows.ts`, `src/store/session-repository.ts`, `src/store/migrations.ts`
- Test: `src/server/open.test.ts`, `src/server/lifecycle.test.ts`, `src/server/recovery.test.ts`, `src/server/launch.test.ts`, `src/store/migrations.test.ts`, `src/testing/repository-contract.ts` (shared by the in-memory and SQLite repositories)

**Interfaces:**
- Consumes: `boundWorkBrief`, `workFactsOf` (Task 2); `WorkBrief`, `SessionDecisionRequest.brief/facts` (Task 1).
- Produces: `OpenSessionRequest.brief`, `SessionRecord.brief`.

- [ ] **Step 1:** Failing tests: "Brief is stored bounded" (summary of 6000 chars → stored summary 2000 chars ending `…`, `truncated: true`); open without brief → `brief` absent. Repository round-trip of a brief object; a stored brief that is not valid `WorkBrief` JSON fails parsing like other corrupt rows; migration `202612240000_sessions_brief`.
- [ ] **Step 2:** Add `brief?` to `SessionRecord`, add `"brief"` to the `NewSession` `Pick` in `store/records.ts`, the column and its mapping in `rows.ts` (`parseStoredJson` with a valibot `workBriefSchema`, `null` → absent) and `session-repository.ts` (`JSON.stringify`); in `openSession` add `...(r.brief === undefined ? {} : { brief: boundWorkBrief(r.brief) })`.
- [ ] **Step 3:** Failing tests: "Replacement keeps the brief" (`pool.replace` → new record and its launch request hold the brief), "Successor of a failed session keeps the brief" (recovery path). Then add `...(rec.brief === undefined ? {} : { brief: rec.brief })` in `reopen.ts`.
- [ ] **Step 4:** Failing `launch.test.ts`: "Launch request carries the brief and facts" (implementer, brief, `high`, two files, fix round 1 → `bed.decider.requests[0]` holds them), "Launch without a brief" (no `brief` key). Then set `...(r.brief === undefined ? {} : { brief: r.brief })` and `facts: workFactsOf(r.work, r.priority)` in `request()`.
- [ ] **Step 5:** Run `bun test packages/session-pool` → PASS.
- [ ] **Step 6:** Commit `feat(session-pool): store the work brief with a session and send it at launch`.

---

## Task 7: Change main session opened with its brief — implements 7

**Covers:** 7.1, 7.2
**Difficulty:** Easy
**Blocked by:** Task 2, Task 6

**Files:**
- Modify: `apps/web/src/lib/server/composition/main-session-request.ts`
- Test: `tests/web/composition/main-session-request.test.ts` (existing; the scenario test was merged there in `e414c931`)

**Interfaces:**
- Consumes: `workBrief` (Task 2), `OpenSessionRequest.brief` (Task 6).

- [ ] **Step 1:** Failing test "Main session carries the change brief": fake `changes.get` returns a started change (a `Change` literal typed by `Change` from `@livespec/changes`, whose started state fills every field of `ChangeState` › `started`; `PIN_V2` from `packages/changes/src/server/test-support.ts` is a usable pin) `add-login` with summary "Add login", reference `#12`, note "Mind the cache"; fake `projects.get`, `workspace.openChange` ok; expect the returned request's `brief` to equal `workBrief({ kind: "change-main", name: "add-login", summary: "Add login", references: ["#12"], notes: ["Mind the cache"] })`.
- [ ] **Step 2:** Set `brief: workBrief({ kind: "change-main", name: change.name, ...change.context })` in `requestOf`.
- [ ] **Step 3:** Run `bun test apps/web/src/lib/server/composition packages/changes` → PASS.
- [ ] **Step 4:** Commit `feat(web): open a change main session with its work brief`.

---

## Task 8: Whole-change check — implements 8

**Covers:** 8.1, 8.2
**Difficulty:** Normal
**Blocked by:** Task 5, Task 7

**Files:** none planned (fixes only where the gate fails).

- [ ] **Step 1:** Run `bun run check` → all five steps pass.
- [ ] **Step 2:** Real stack: start the dev server (`LIVESPEC_DATA_DIR=<existing dir> bun run --filter @livespec/web dev`) with a decider entry pointing at a local loopback stub (`http://127.0.0.1:<port>`) that logs the request body and answers `model` with a Choice of its first option and `tier` and `effort` with Score probabilities over the level indices of the request; start a change; confirm the stub received `state.work` with the change summary, Score questions for `tier` and `effort` and no `targetMix`, and the stored `decider_decisions` row has `rubric_version` 1 and `brief_chars` > 0 (sqlite query). When no agent/model is available to launch, record the limitation and the closest evidence (pool test against the scripted transport) in apply.md.
- [ ] **Step 3:** Commit any fixes.

---

## Scenario → test

- domain-contracts › Fake keeps the brief of a session request → `contracts/src/ports/decider/fake.test.ts`
- domain-contracts › Valid session answer is returned / Build-mode answer is returned / Scoring answer is returned / Scoring carries the cache-breaking trait / Effort answer carries probabilities / Fake returns the probabilities / Session answer carries probabilities / Fake returns the session probabilities → existing `contracts/src/testing/decider.ts` suite and `fake.test.ts`, unchanged
- decider-rules › Fields per kind → `decider/src/rules/brief.test.ts`
- decider-rules › Change main brief → `decider/src/rules/brief.test.ts`
- decider-rules › Last failure only on a fix round → `brief.test.ts`
- decider-rules › Diff size as words → `brief.test.ts`
- decider-rules › Large diff → `brief.test.ts`
- decider-rules › Mark counts toward the bound → `brief.test.ts`
- decider-rules › Long summary is cut → `brief.test.ts`
- decider-rules › Lowest priority dropped first → `brief.test.ts`
- decider-rules › Long list keeps its first items → `brief.test.ts`
- decider-rules › Brief within the bounds is unchanged → `brief.test.ts`
- decider-rules › Given brief is bounded → `brief.test.ts`
- decider-system-one › Edit without a version bump fails → `decider-system-one/src/domain/rubric.test.ts` (fingerprint)
- decider-system-one › Rubric version 1 anchors → `domain/rubric.test.ts` ("level what texts are the specified ones")
- decider-system-one › Tier and effort are Score questions → `domain/wire.test.ts`
- decider-system-one › Levels are anchored and ordered → `wire.test.ts` (and `rubric.test.ts` for the `what` text)
- decider-system-one › Only offered levels are sent → `wire.test.ts`
- decider-system-one › Level indices map back to efforts → `wire.test.ts`
- decider-system-one › Missing level index is invalid → `wire.test.ts`
- decider-system-one › Absent tier answer is accepted → `wire.test.ts`
- decider-system-one › Single offered effort is not asked → `wire.test.ts`
- decider-system-one › Offered efforts end at xhigh / Candidates pass through unchanged → existing `wire.test.ts`, `session-decision.test.ts`
- decider-system-one › Three questions are asked → `wire.test.ts` (updated: levels for `tier` and `effort`)
- decider-system-one › Probabilities are read from the answer → `wire.test.ts` (updated: Score answers for `tier` and `effort`)
- decider-system-one › Brief and facts reach the entry → `wire.test.ts`
- decider-system-one › No brief is sent as null → `wire.test.ts`
- decider-system-one › Files are capped → `wire.test.ts` (and `decider/src/rules/facts.test.ts`)
- decider-system-one › Fix round sent in words → `wire.test.ts`
- decider-system-one › Target mix is not sent → `wire.test.ts`
- decider-system-one › Record without a brief → `server/session-decision.test.ts`
- decider-system-one › Record keeps the rubric version and brief length → `session-decision.test.ts`
- decider-system-one › Decision recorded and published / Rules decision is published / Effort record keeps the data for tuning / Records keep mode, role and milestone kind / Decisions of a mode in one query / Failing bus does not fail the decision / Event without a tier move → existing `server/decision-events.test.ts`, `server/session-decision.test.ts`, `store/sqlite-store.test.ts`, unchanged
- decider-tier-scoring › Record keeps the tuning data → existing `session-decision.test.ts`
- decider-tier-scoring › Rules decision keeps the rubric version → `session-decision.test.ts`
- decider-tuning › Older rubric never enters → `domain/tuning/samples.test.ts`
- decider-tuning › Session of an older rubric gives no sample → `samples.test.ts`
- decider-tuning › Reviewer decisions enter / Rules decisions never enter / Answer without probabilities never enters / Tier down keeps Jev's score / Rules after an empty tier / Modes are not mixed / Window keeps the latest samples / Subagent gives its creation score / First milestone replaces the creation score / One sample per phase segment / Kept level gives no sample → existing `domain/tuning/samples.test.ts`, kept green by the `sessionRecord` default (Task 5)
- session-pool › Brief is stored bounded → `session-pool/src/server/open.test.ts`
- session-pool › Open is idempotent per generation / Orchestrator is refused → existing `open.test.ts`
- session-pool › Launch request carries the brief and facts → `server/launch.test.ts`
- session-pool › Launch without a brief → `launch.test.ts`
- session-pool › Decider picks the model / Decision is linked to the session / Every decider fails / No candidate keeps the session pending / Effort is clamped / Unknown agent is not offered for a reviewer / Only unknown agents keep a reviewer pending / Unknown agent still serves writing roles → existing `server/launch.test.ts`, unchanged
- session-pool › Main session carries the change brief → `tests/web/composition/main-session-request.test.ts`
- session-pool › Successor of a failed session keeps the brief → `server/recovery.test.ts`
- session-pool › Replacement keeps the brief → `server/lifecycle.test.ts`
- session-pool › Replace moves unread Inputs → existing `main-sessions.test.ts`
