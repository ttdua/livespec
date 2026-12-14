# Decider Work Brief Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Send a bounded work brief and typed work facts with every launch decision, ask `tier` and `effort` under a versioned anchored rubric, and keep tuning on one rubric scale.

**Architecture:** A pure brief builder and facts mapper in `@livespec/decider`; `session-pool` stores the rendered brief with the session and puts brief and facts into `SessionDecisionRequest`; `decider-system-one` renders them into the System One session state with rubric criteria, records the rubric version and brief length, and filters tuning samples by version. The change main session's opener in `apps/web` renders the change brief.

**Tech Stack:** TypeScript on Bun, `bun test`, Kysely on SQLite (module migrations), valibot row parsing.

## Global Constraints

- Bound: `WORK_BRIEF_MAX_CHARS = 4000`; cut marker line `[truncated]` within the bound.
- Files in work facts: the first 50.
- `RUBRIC_VERSION = 1`; records without a version count as 0.
- Session wire: no `targetMix`; `brief` is `null` when absent. Effort wire unchanged.
- The brief text is never stored in a decision record and never logged.
- Additive migrations only, nullable columns, no backfill.
- `packages/decider/src` and `packages/decider-system-one/src/domain` stay pure (repository guards).
- Bun only; exact versions; no lint suppressions.
- `exactOptionalPropertyTypes` is on: optional fields are set by conditional spread (`...(x === undefined ? {} : { brief: x })`), never assigned `undefined`.
- Out of scope: other readers of the mode's decisions (`creationPairs`, `flipFlopShare`, `rulesFallbackShare`) stay unfiltered by rubric version; the specs name only the tier and effort windows.

## Review Focus

- A brief with only empty sections renders as an empty string → the pool stores no brief (absent), not `""`, and the opener sends none (Task 2, Task 6, Task 7).
- A brief of exactly 4000 characters is left untouched with no marker; 4001 is cut and marked (Task 2).
- `max` is offered to no decider; the rubric has no `max` criterion and the wire offers only `offerableEfforts` (Task 3).
- Multi-byte text (Vietnamese, emoji) near the bound: the bound counts JavaScript string length and never splits a surrogate pair (Task 2).
- A session opened before the upgrade (no `brief` column value) launches with `brief` absent and `brief_chars` 0 (Task 4, Task 6).
- An effort decision row (no rubric version) never makes a current-version session lose its milestone samples (Task 5).
- A rubric criteria edit without a version bump is caught by the fingerprint test (Task 3).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `WorkFacts` (`@livespec/contracts`) | new | `{ readonly difficulty?: Difficulty; readonly files?: readonly string[]; readonly fixRound?: number; readonly persona?: "security" \| "ui"; readonly risky?: boolean; readonly priority?: Priority }` | yes |
| `SessionDecisionRequest` | modified | adds `readonly brief?: string; readonly facts?: WorkFacts` | yes |
| `WorkBriefSource` (`@livespec/decider`) | new | `{ kind: "change-main"; name: string; summary: string; references: readonly string[]; notes: readonly string[] } \| { kind: "shaping"; title: string; sources: readonly { title: string; body: string }[]; related: readonly string[] } \| { kind: "implementer"; title: string; description: string; acceptance: readonly string[]; files: readonly string[]; fixRound: number; lastFailure?: string } \| { kind: "reviewer"; persona?: ReviewerPersona; diff: { files: number; lines: number }; summary: string } \| { kind: "verifier"; target: string; scope: string } \| { kind: "scout"; question: string; scope: string }` | yes |
| `renderWorkBrief` | new | `(source: WorkBriefSource) => string` | yes |
| `boundBrief` | new | `(text: string) => string` | yes |
| `WORK_BRIEF_MAX_CHARS` | new | `4000` | yes |
| `workFactsOf` | new | `(work: Work, priority?: Priority) => WorkFacts` | yes |
| `RUBRIC_VERSION`, `SESSION_RUBRIC` (`decider-system-one/domain/rubric.ts`) | new | `1`; `{ version: 1; instruction: string; tiers: Record<ModelTier, string>; efforts: Record<"low"\|"medium"\|"high"\|"xhigh", string> }` | no |
| System One session state | modified | `state.workProfile` gains `difficulty`, `files`, `fixRound`, `persona`, `risky`, `priority` (each `null` when absent); new `state.brief: string \| null`; `state.targetMix` removed | yes (wire) |
| `DecisionRecord` | modified | adds `readonly rubricVersion?: number; readonly briefChars?: number` | no |
| `decider_decisions` table | modified | `rubric_version integer null`, `brief_chars integer null` (migration `202612240000_deciders_rubric_columns`) | no |
| `OpenSessionRequest` (`@livespec/session-pool/server`) | modified | adds `readonly brief?: string` | yes |
| `SessionRecord` | modified | adds `readonly brief?: string` | no |
| `sessions` table | modified | `brief text null` (migration `202612240000_sessions_brief`) | no |

---

## Task 1: Contract types — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/ports/decider/port.ts` (the package entry already re-exports it with `export *`)
- Test: `packages/contracts/src/ports/decider/fake.test.ts`

**Interfaces:**
- Produces: `WorkFacts`, `SessionDecisionRequest.brief`, `SessionDecisionRequest.facts`.

- [ ] **Step 1:** Write test `"Fake keeps the brief of a session request"`: arrange `ScriptedDecider` with a session answer, call `decideSession({ ...req, brief: "B", facts: { difficulty: "high", files: ["a.ts"] } })`; expect `decider.requests[0]` to equal the request with that brief and facts.
- [ ] **Step 2:** Run `bun test packages/contracts/src/ports/decider` → FAIL (type error on `brief`).
- [ ] **Step 3:** Add `WorkFacts` and the two optional fields per Contracts.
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
- Produces: `WorkBriefSource`, `renderWorkBrief`, `boundBrief`, `WORK_BRIEF_MAX_CHARS`, `workFactsOf`.

- [ ] **Step 1:** Write failing tests in `brief.test.ts`, one per scenario: "Change main brief" (sections `## Name`, `## Summary`, `## References` in that order, no `## Notes`), "Last failure only on a fix round", "Lowest priority dropped first" (name + full 1000-char summary + start of notes, ends `[truncated]`, length ≤ 4000), "Later sections dropped after a cut" (9000-char summary, two references: no `## References`, ends `[truncated]`, ≤ 4000), "Given text is bounded" (`boundBrief("x".repeat(6000))` ≤ 4000, ends `[truncated]`). Add: all sections empty → `""`; a render of exactly 4000 characters is unchanged with no marker and one of 4001 is cut and marked; a cut never ends inside a surrogate pair (`"😀".repeat(3000)` cut result is valid UTF-16).
- [ ] **Step 2:** Run `bun test packages/decider/src/rules/brief.test.ts` → FAIL.
- [ ] **Step 3:** Implement: each kind maps to an ordered list of `{ heading, body }`; empty bodies dropped; sections joined with a blank line, each `## <Heading>\n<body>` (lists as `- item`). Bound: when the full render is ≤ 4000 characters return it unchanged. Otherwise, with `room = 4000 - "\n[truncated]".length`, append whole sections (separators and heading lines count) while they fit in `room`; cut the first that does not fit to the room left (step back one code unit if the cut lands after a high surrogate), drop the rest, then append `\n[truncated]`. `boundBrief` applies the same rule to plain text.
- [ ] **Step 4:** Write failing tests in `facts.test.ts`: implementer with 80 files, difficulty `high`, fix round 2, risky → facts with the first 50 files, `high`, `2`, `true`; reviewer persona `security` → `persona: "security"`; main work + priority `urgent` → `{ priority: "urgent" }` and no other keys.
- [ ] **Step 5:** Implement `workFactsOf` with an exhaustive switch on `work.kind` (use `rules/exhaustive.ts`).
- [ ] **Step 6:** Run `bun test packages/decider` (includes the purity guard in `tests/repo`) → PASS; `bun run lint`.
- [ ] **Step 7:** Commit `feat(decider): render a bounded work brief and work facts`.

---

## Task 3: Rubric and session wire — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `packages/decider-system-one/src/domain/rubric.ts`, `packages/decider-system-one/src/domain/rubric.test.ts`
- Modify: `packages/decider-system-one/src/domain/wire.ts`, `packages/decider-system-one/src/domain/wire.test.ts`, `packages/decider-system-one/src/server/requests.ts` (only if a test shows brief/facts dropped)

**Interfaces:**
- Consumes: `SessionDecisionRequest.brief`, `.facts` (Task 1).
- Produces: `RUBRIC_VERSION`, `SESSION_RUBRIC`.

- [ ] **Step 1:** Write failing `rubric.test.ts`: version is 1; `tiers` and `efforts` hold exactly the criteria of decider-system-one › "Session rubric criteria" (copy the table text verbatim); the instruction names tier = capability, effort = care, model = fit, and "absolute terms".
- [ ] **Step 2:** Implement `rubric.ts` (pure data, no imports beyond `@livespec/contracts` types); run → PASS.
- [ ] **Step 2b:** Add the fingerprint test: `createHash("sha256")` of `JSON.stringify({ instruction, tiers, efforts })` must equal `FINGERPRINTS[RUBRIC_VERSION]` (`FINGERPRINTS: Record<number, string>` in the test, entries kept for every past version); pin the hash computed from the rubric just written; run → PASS; a local edit of one criterion makes it FAIL.
- [ ] **Step 3:** Replace the existing `targetMix` assertion of the session state in `wire.test.ts` (around line 99) and write failing cases under `toQuestions("session", …)`: "Brief and facts reach the entry", "No brief is sent as null", "Files are capped" (80 files in → 50 in `state.workProfile.files`), "Target mix is not sent" (`state` has no `targetMix` key; `riskSignals` present), "Shared instruction on every question" (`tier`, `model`, `effort` `instructions` equal `SESSION_RUBRIC.instruction`), "Criteria are anchored", "Frontier criterion only when offered"; and effort wire still has `targetMix`.
- [ ] **Step 4:** Update `sessionWire`; criteria for `tier`/`effort` come from `SESSION_RUBRIC` keyed by offered option; the effort options are `offerableEfforts(r.offeredEfforts)` (no `max`, so every option has a criterion); `model` keeps `model: <id>` criteria.
- [ ] **Step 5:** Run `bun test packages/decider-system-one` → PASS (existing "Three questions are asked", "Offered efforts end at xhigh", "Candidates pass through unchanged" still green).
- [ ] **Step 6:** Commit `feat(decider-system-one): ask tier and effort under an anchored rubric with the work brief`.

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
- [ ] **Step 3:** Failing `session-decision.test.ts`: "Record keeps the rubric version and brief length" (812-char brief → `rubricVersion` 1, `briefChars` 812, and `JSON.stringify(record)` does not contain the brief text), "Record without a brief" (`briefChars` 0), "Rules decision keeps the rubric version".
- [ ] **Step 4:** `SessionBase` gains `briefChars`, set to `req.brief?.length ?? 0` where `base` is built in `session-decision.ts`; `baseDraft` adds `rubricVersion: RUBRIC_VERSION` and `briefChars`.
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
- Consumes: `boundBrief`, `workFactsOf` (Task 2); `SessionDecisionRequest.brief/facts` (Task 1).
- Produces: `OpenSessionRequest.brief`, `SessionRecord.brief`.

- [ ] **Step 1:** Failing tests: "Brief is stored bounded" (6000 chars → stored ≤ 4000, ends `[truncated]`); open without brief → `brief` absent; open with `""` → absent. Repository round-trip; migration `202612240000_sessions_brief`.
- [ ] **Step 2:** Add `brief?` to `SessionRecord`, add `"brief"` to the `NewSession` `Pick` in `store/records.ts`, the column and its mapping in `rows.ts` and `session-repository.ts`; in `openSession` add `...(r.brief === undefined || r.brief === "" ? {} : { brief: boundBrief(r.brief) })`.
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
- Test: `apps/web/src/lib/server/composition/main-session-request.test.ts` (create)

**Interfaces:**
- Consumes: `renderWorkBrief` (Task 2), `OpenSessionRequest.brief` (Task 6).

- [ ] **Step 1:** Failing test "Main session carries the change brief": fake `changes.get` returns a started change (a `Change` literal typed by `Change` from `@livespec/changes`, whose started state fills every field of `ChangeState` › `started`; `PIN_V2` from `packages/changes/src/server/test-support.ts` is a usable pin) `add-login` with summary "Add login", reference `#12`, note "Mind the cache"; fake `projects.get`, `workspace.openChange` ok; expect the returned request's `brief` to equal `renderWorkBrief({ kind: "change-main", name: "add-login", summary: "Add login", references: ["#12"], notes: ["Mind the cache"] })`.
- [ ] **Step 2:** Set `brief` in `requestOf` by conditional spread, leaving it out when the render is `""`.
- [ ] **Step 3:** Run `bun test apps/web/src/lib/server/composition packages/changes` → PASS.
- [ ] **Step 4:** Commit `feat(web): open a change main session with its work brief`.

---

## Task 8: Whole-change check — implements 8

**Covers:** 8.1, 8.2
**Difficulty:** Normal
**Blocked by:** Task 5, Task 7

**Files:** none planned (fixes only where the gate fails).

- [ ] **Step 1:** Run `bun run check` → all five steps pass.
- [ ] **Step 2:** Real stack: start the dev server (`LIVESPEC_DATA_DIR=<existing dir> bun run --filter @livespec/web dev`) with a decider entry pointing at a local loopback stub (`http://127.0.0.1:<port>`) that logs the request body and answers the three questions with options taken from the request (the first `model` option, `tier` and `effort` choices among the offered ones); start a change; confirm the stub received `state.brief` with the change summary and no `targetMix`, and the stored `decider_decisions` row has `rubric_version` 1 and `brief_chars` > 0 (sqlite query). When no agent/model is available to launch, record the limitation and the closest evidence (pool test against the scripted transport) in apply.md.
- [ ] **Step 3:** Commit any fixes.

---

## Scenario → test

- domain-contracts › Fake keeps the brief of a session request → `contracts/src/ports/decider/fake.test.ts`
- domain-contracts › (existing scenarios) → existing contract suite, unchanged
- decider-rules › Change main brief → `decider/src/rules/brief.test.ts`
- decider-rules › Last failure only on a fix round → `brief.test.ts`
- decider-rules › Lowest priority dropped first → `brief.test.ts`
- decider-rules › Later sections dropped after a cut → `brief.test.ts`
- decider-rules › Given text is bounded → `brief.test.ts`
- decider-system-one › Edit without a version bump fails → `decider-system-one/src/domain/rubric.test.ts` (fingerprint)
- decider-system-one › Shared instruction on every question → `domain/wire.test.ts`
- decider-system-one › Criteria are anchored → `wire.test.ts`
- decider-system-one › Frontier criterion only when offered → `wire.test.ts`
- decider-system-one › Offered efforts end at xhigh / Candidates pass through unchanged / Three questions are asked / Probabilities are read from the answer → existing `wire.test.ts`, `session-decision.test.ts`
- decider-system-one › Brief and facts reach the entry → `wire.test.ts`
- decider-system-one › No brief is sent as null → `wire.test.ts`
- decider-system-one › Files are capped → `wire.test.ts` (and `decider/src/rules/facts.test.ts`)
- decider-system-one › Target mix is not sent → `wire.test.ts`
- decider-system-one › Record without a brief → `server/session-decision.test.ts`
- decider-system-one › Record keeps the rubric version and brief length → `session-decision.test.ts`
- decider-system-one › (existing Recorded decisions scenarios) → existing `decision-events.test.ts`, `sqlite-store.test.ts`
- decider-tier-scoring › Record keeps the tuning data → existing `session-decision.test.ts`
- decider-tier-scoring › Rules decision keeps the rubric version → `session-decision.test.ts`
- decider-tuning › Older rubric never enters → `domain/tuning/samples.test.ts`
- decider-tuning › Session of an older rubric gives no sample → `samples.test.ts`
- decider-tuning › (existing Tier window / Effort window scenarios) → existing `samples.test.ts`
- session-pool › Brief is stored bounded → `session-pool/src/server/open.test.ts`
- session-pool › Open is idempotent per generation / Orchestrator is refused → existing `open.test.ts`
- session-pool › Launch request carries the brief and facts → `server/launch.test.ts`
- session-pool › Launch without a brief → `launch.test.ts`
- session-pool › (existing Session decision scenarios) → existing `launch.test.ts`
- session-pool › Main session carries the change brief → `apps/web/src/lib/server/composition/main-session-request.test.ts`
- session-pool › Successor of a failed session keeps the brief → `server/recovery.test.ts`
- session-pool › Replacement keeps the brief → `server/lifecycle.test.ts`
- session-pool › Replace moves unread Inputs → existing `main-sessions.test.ts`
