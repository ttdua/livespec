## 1. Contract: brief and work facts on the session request

Blocked by: none

- [ ] 1.1 Add `WorkFacts` (`difficulty?`, `files?`, `fixRound?`, `persona?`, `risky?`, `priority?`) and optional `brief?: string` and `facts?: WorkFacts` to `SessionDecisionRequest` in `packages/contracts/src/ports/decider/port.ts`; export them from the package entry
- [ ] 1.2 Test in `packages/contracts/src/testing/decider.ts` (contract suite) or the fake test: the scripted decider records a session request with the same brief and facts (domain-contracts › "Fake keeps the brief of a session request")

## 2. Work brief builder in `@livespec/decider`

Blocked by: 1

- [ ] 2.1 Write failing tests in `packages/decider/src/rules/brief.test.ts` for every scenario of decider-rules › "Work brief" and "Work brief bound" (sections per kind, empty sections left out, last failure only on fix round ≥ 1, kept-in-order truncation, `[truncated]`, given text bounded)
- [ ] 2.2 Implement `WorkBriefSource` (discriminated by kind), `renderWorkBrief`, `boundBrief` and `WORK_BRIEF_MAX_CHARS` (4000) in `packages/decider/src/rules/brief.ts`; export from `packages/decider/src/index.ts`; keep the package purity guard green
- [ ] 2.3 Implement `workFactsOf(work: Work, priority?)` next to `workProfile` (files capped at the first 50) with its unit test

## 3. Rubric, session wire and request context in `decider-system-one`

Blocked by: 1

- [ ] 3.1 Failing tests in `packages/decider-system-one/src/domain/rubric.test.ts`: version 1, shared instruction, one anchored criterion per tier and effort option (table of decider-system-one › "Session rubric criteria"), fingerprint test pinning a SHA-256 of instruction and criteria per version
- [ ] 3.2 Implement `domain/rubric.ts` (`RUBRIC_VERSION`, instruction, criteria)
- [ ] 3.3 Failing tests in `domain/wire.test.ts`: session state holds `brief` (or `null`) and facts inside `workProfile`, files capped at 50, no `targetMix`, `riskSignals` still sent; `tier` and `effort` criteria are the anchored ones (frontier only when offered); every question carries the shared instruction; effort wire unchanged
- [ ] 3.4 Update `sessionWire` in `domain/wire.ts` to use the rubric, the brief and facts, and drop `targetMix` from the session state only; `server/requests.ts` passes brief and facts through untouched

## 4. Decision records: rubric version and brief length

Blocked by: 3

- [ ] 4.1 Failing store tests (`store/sqlite-store.test.ts` and the in-memory store contract) that a session record round-trips `rubricVersion` and `briefChars`, and an older row without them reads as absent
- [ ] 4.2 Add migration `deciders` `202612240000_deciders_rubric_columns` (nullable `rubric_version`, `brief_chars` on `decider_decisions`), schema types, `rows.ts`, `parse-stored.ts`, `DecisionRecord` fields
- [ ] 4.3 Failing tests in `server/session-decision.test.ts`: answered and rules records hold rubric version 1 and the brief length (0 without a brief), and no record field holds the brief text; then set them in `session-record.ts` (`baseDraft`)

## 5. Tuning windows filter by rubric version

Blocked by: 4

- [ ] 5.1 Failing tests in `domain/tuning/samples.test.ts`: older-rubric session decisions give no tier sample; a session whose decision has no rubric version gives no effort sample, its milestones included (decider-tuning scenarios)
- [ ] 5.2 Filter by `rubricVersion === RUBRIC_VERSION` (absent = 0) in `tierSamples` and the effort window in `domain/tuning/samples.ts`

## 6. Session pool: store, keep and send the brief

Blocked by: 2

- [ ] 6.1 Failing tests in `server/open.test.ts`: a brief of 6000 characters is stored bounded and marked; no brief stays absent
- [ ] 6.2 Add `brief?: string` to `OpenSessionRequest` (`server/deps.ts`), `SessionRecord`, migration `sessions` `202612240000_sessions_brief` (nullable `brief`), schema, `rows.ts`, `session-repository.ts`; bound with `boundBrief` in `openSession`
- [ ] 6.3 Failing tests in `server/lifecycle.test.ts` / `recovery.test.ts`: replace and the successor of a failed session keep the brief; then copy `brief` in `server/reopen.ts`
- [ ] 6.4 Failing tests in `server/launch.test.ts`: the request given to the decider list holds the session's brief and `workFactsOf(work, priority)`; a session without a brief launches as before; then set them in `request()` in `server/launch-decision.ts`

## 7. Change main session opened with its brief

Blocked by: 2, 6

- [ ] 7.1 Failing test for `apps/web/src/lib/server/composition/main-session-request.ts`: the open request of a started change carries `renderWorkBrief({ kind: "change-main", name, summary, references, notes })`
- [ ] 7.2 Set `brief` in `requestOf`; check `ensureMainSession` and replace paths still pass (`packages/changes` and composition tests)

## 8. Whole-change check

Blocked by: 5, 7

- [ ] 8.1 Run `bun run check`; fix any type, lint or format failure
- [ ] 8.2 Real-stack check through the dev server: start a change on the dev fixture store with a configured decider entry (or the scripted transport) and confirm the stored decision record holds rubric version 1 and a non-zero brief length, and the System One payload holds the brief; record the evidence in apply.md
