# Review Findings Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** Add `@livespec/reviews` (review rounds, findings, verdicts, rebuttals, routing, dispositions, finding decisions, reads and adapters) and wire it so every review finding is closed with a recorded disposition and none is orphaned.

**Architecture:** A new workflow package shaped like `@livespec/units`. It has a pure `domain/` and `server/` commands that run in one `transact` unit and publish after commit. Other modules are reached only through ports that the composition root binds. Small, additive changes in `contracts`, `requests` and `changes` provide the event, the ids, notes-required options, `withdraw` and the incoming-findings section. Follow-up work (a new change or a Shaping) runs as an outbox effect with idempotent creators.

**Tech Stack:** Bun, TypeScript, Kysely on SQLite (`@livespec/store`), Valibot, `bun:test`.

## Global Constraints

- Bun only (`bun`, `bunx`). Pin exact versions (`bun add -E`). No new external dependency.
- `@livespec/reviews` runtime deps: exactly `@livespec/contracts`, `@livespec/references`, `@livespec/store`, `kysely`, `valibot`. No import of `changes`, `requests`, `units`, `shapings` or `di`.
- `packages/reviews/src/domain/` imports only `@livespec/contracts` and other domain modules. No `Date.now()`, `new Date()`, `Math.random()`, `crypto.`, `Bun.` or `process.`.
- `license: "SEE LICENSE IN LICENSE.md"`. Code, comments and commits are in English. `#lib` imports in `apps/web`.
- TDD: write the failing test first. Lint is strict in production code, and every suppression needs an owner-approved entry in `lint/exceptions.json`. Ask before adding one.
- Every command runs in one store transaction. Events are published after commit. Spans are named `reviews.<command>` with `change.id`.
- The gate is `bun run check` (typecheck, lint, format:check, test, build).

## Review Focus

- A finding closed by two paths at once: an agent `closeFindings` racing the follow-up effect. Expect `decision-pending` until the effect records, and the effect to create nothing for a closed finding (Task 7 tests).
- A return from `review` to `build` with open findings. Expect them still reported when `review` is entered again (Task 5 `evaluatePhase` test, Task 8 exit-check test).
- An abandoned or merged origin change while a decision is pending. `requests` withdraws it, and the finding stays open and listed (Task 7 withdrawal test).
- A created follow-up change left over when a finding is closed `fixed` mid-effect. Expect the finding to stay `fixed` and the change to stay visible and abandonable (Task 7 edge test).
- Large batches: `submitFindings` with 50 items must stay one transaction and keep `listFindings` at a fixed query count (Task 8 query-count test).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `ID_KINDS` / `ReviewId`, `FindingId` | modified | adds `"review"`, `"finding"`; `type ReviewId = Id<"review">`, `type FindingId = Id<"finding">` | yes |
| `DomainEvent` `reviews.changed` | new | `{ changeId: ChangeId; version: number }`; `EVENT_TYPES` length 48 | yes |
| `RequestOption.requiresNotes` | modified | `requiresNotes?: boolean` (default `false`) on request content options | yes |
| `RequestsService.withdraw` | new | `withdraw(id: RequestId, reason: string): Async<Request, "request-not-found" \| "request-closed">` | yes |
| `IncomingFindings` (changes port) | new | `{ of(changeId: ChangeId): Promise<readonly IncomingFinding[]> }`; `IncomingFinding = { findingId: string; title: string; severity: string; location: string; evidence: string; fix: string; originChangeId: ChangeId; reason: string }` | yes |
| `Severity` | new | `"critical" \| "major" \| "minor" \| "nit"` | yes |
| `FindingCategory` | new | `"defect" \| "decision" \| "out-of-scope" \| "lowered-standards"` | yes |
| `FindingLocation` | new | `{ kind: "file"; path: string; line?: number } \| { kind: "reference"; ref: string; version?: number }` (version is stored at submit) | yes |
| `ReviewSubject` | new | `{ kind: "change" } \| { kind: "unit"; unitId: UnitId }` | yes |
| `SubjectKey` | new | `{ changeId; phaseId: string; unitId?: UnitId; persona?: string }`, serialised `"<changeId>/<phaseId>/<unitId\|->/<persona\|->"` | no |
| `Route` | new | `{ kind: "question" } \| { kind: "follow-up" } \| { kind: "reopen-unit"; unitId: UnitId } \| { kind: "fix-here" }` | yes |
| `Verdict` | new | `{ verdict: "confirmed" \| "refuted"; reason: string; sessionId: SessionId; at: string }` (no field named `outcome`: the MCP registry refuses such keys) | yes |
| `Disposition` | new | `DispositionBase & ({ kind: "fixed"; evidence: { commit: string } \| { ref: string; version: number } } \| { kind: "rejected"; verification?: string } \| { kind: "moved-to-change"; changeId: ChangeId } \| { kind: "new-change"; changeId: ChangeId } \| { kind: "needs-shaping"; shapingId: ShapingId })` with `DispositionBase = { reason: string; by: "agent" \| "user"; at: string }` (`reason` is `""` only for `fixed`) | yes |
| `DecisionOption` | new | `"fix-here" \| "new-change" \| "shaping" \| "skip"` | yes |
| `FindingDecision` | new | `{ n: number; requestId: RequestId; reason: string; changeName: string; shapingTitle: string; state: "pending" \| { answered: DecisionOption; notes?: string } \| "withdrawn" }` | yes |
| `Round` | new | `{ id: ReviewId; projectId; changeId; phaseId; phaseKind: PhaseKind; iteration; subject: ReviewSubject; persona?: string; number: number; reviewerSession: SessionId; advisory: boolean; headSha: string; state: "open" \| "completed"; summary?: string; openedAt: Date; completedAt?: Date }` (deviation in apply, internal: `Date` like units receipts) | yes |
| `Finding` | new | `{ id: FindingId; roundId; changeId; severity; category; title; location; evidence; fix; route: Route; itemVersion: number; verdicts: Verdict[]; rebuttals: { evidence: string; at: string }[]; decisions: FindingDecision[]; choice?: DecisionOption; disposition?: Disposition }` | yes |
| `ReviewErrorCode` | new | `"batch-too-large" \| "invalid-round" \| "change-not-active" \| "unknown-unit" \| "round-open" \| "previous-round-open-findings" \| "review-rounds-exhausted" \| "round-not-found" \| "round-not-open" \| "finding-not-found" \| "finding-closed" \| "decision-pending" \| "invalid-decision" \| "decision-unavailable"` (`FindingDecisions.open` → `invalid-request` maps to `decision-unavailable`) | yes |
| `ItemRefusal` | new | `{ index: number; code: "invalid-finding" \| "invalid-verdict" \| "invalid-rebuttal" \| "invalid-disposition" \| "finding-not-found" \| "finding-closed" \| "user-decision-required" \| "decision-pending" \| "invalid-target" \| "target-not-open" \| "fix-not-verified"; issues?: { path: string; message: string }[] }` | yes |
| `BatchAnswer<T>` | new | `{ accepted: T[]; refused: ItemRefusal[] }` | yes |
| `ReviewsService` | new | `openRound(input: unknown): Async<Round, ReviewErrorCode>` (a cap refusal carries `details.requestId`); `submitFindings(roundId, items: unknown[]): Async<BatchAnswer<Finding>, "round-not-found" \| "round-not-open">`; `completeReview(roundId, summary?): Async<Round, "round-not-found" \| "round-not-open">`; `submitVerdicts(sessionId: SessionId, items: unknown[]): Async<BatchAnswer<Finding>, never>` (item: `{ findingId; verdict: "confirmed" \| "refuted"; reason: string }`); `rebutFindings(changeId, items: unknown[]): Async<BatchAnswer<Finding>, never>`; `closeFindings(changeId, items: unknown[]): Async<BatchAnswer<Finding>, never>`; `requestFindingDecision(findingId, input: unknown): Async<FindingDecision, "invalid-decision" \| "finding-not-found" \| "finding-closed" \| "decision-pending" \| "decision-unavailable">`; `resumeDecisions(): Promise<number>`; `listFindings(changeId): Promise<RoundView[]>`; `listDeferredFindings(projectId): Promise<DeferredRow[]>`; `incomingFindings(changeId): Promise<IncomingFinding[]>`; `exitCheck: ReviewsExitCheck`; `reviewFindings: ReviewsFindingsReport`; `unitReviews: ReviewsUnitReviews` | yes |
| `RoundView` | new | `Round & { findings: FindingView[] }` with `FindingView = Finding & { disputed: boolean }` (findings ordered by submit; deviation in apply, internal: `disputed` added) | yes |
| `NewFinding` | new | `{ severity; category; title; location: FindingLocation; evidence: string; fix: string }` (validated input) | no |
| `ReviewIssue` | new | `{ source: "reviews"; code: "open-finding" \| "review-open" \| "review-missing" \| "review-stale"; message: string; subject?: string }` (structurally equal to `changes`' `ExitIssue`; reviews does not import it) | yes |
| `ReviewsExitCheck` | new | `{ issues(input: { change: { id: ChangeId }; phase: { id: string; kind: PhaseKind; checks: readonly string[] }; iteration: number }): Promise<readonly ReviewIssue[]> }` (structural match of `PhaseExitCheck`) | yes |
| `ReviewsFindingsReport` | new | `{ ofPhase(q: { changeId: ChangeId; phaseId: string; iteration: number; review: "spec" \| "plan" }): Promise<{ ran: boolean; findings: { id: string; title: string; severity: string; disposition?: string; open: boolean }[] }> }` (structural match of `requests`' `ReviewFindings`) | yes |
| `ReviewsUnitReviews` | new | `{ ofChange(id: ChangeId): Promise<ReadonlyMap<UnitId, { latestClean: boolean \| undefined; openFindings: number }>> }` (structural match of `units`' `UnitReviews`) | yes |
| `ReviewsIncoming` | new | `{ of(changeId): Promise<IncomingFinding[]> }` with a reviews-local `IncomingFinding` of the same shape as the `changes` one (structural, no import) | yes |
| `DeferredRow` | new | `{ findingId; originChangeId; title; severity; reason; target: { kind: "change"; changeId; name; stage; status; phaseId?; priority } \| { kind: "shaping"; shapingId; title; status; changes: { changeId; name; stage; status }[] }; handoffLost: boolean }` | yes |
| Reviews ports | new | `ChangeFacts { get(id): Promise<ChangeFact \| undefined>; ofProject(projectId): Promise<ChangeFact[]> }` with `ChangeFact = { id; projectId; name; stage: "not-started" \| "started" \| "closed"; closeOutcome?: "merged" \| "abandoned"; phase?: { id; kind; iteration; checks: string[] }; status: string; priority: string; mainSession?: SessionId }`; `ChangeHeads { head(changeId): Promise<string> }`; `UnitFiles { of(changeId): Promise<{ unitId; files: string[] }[]> }` (plan order, dropped excluded); `FixEvidence { commitVerified(changeId, sha, after: string): Promise<boolean> /* a green merged finish receipt of a unit of the change whose unit head is sha or a descendant, and sha is not an ancestor of `after` (the round's reviewed sha) */; refVersion(projectId, ref): Promise<number \| undefined> }`; `ReviewLimits { reviewRounds(changeId): Promise<number> }`; `ReviewRequests { raiseStuck({ projectId; changeId; subject: string; rounds: number; key: string }): Promise<RequestId>; stuckAnswer(changeId, id): Promise<"continue" \| "not-continue" \| "pending"> }` (withdrawn → `not-continue`); `FindingDecisions { open({ projectId; changeId; findingRef: string; title; reason; consequences: Record<DecisionOption, string>; recommended?: DecisionOption; key: string }): Async<RequestId, "invalid-request">; withdraw(id, reason): Promise<void>; answered(ids: RequestId[]): Promise<Map<RequestId, { option: DecisionOption; notes?: string } \| "withdrawn">> }`; `FollowUpWork { createChange({ projectId; name; priority: string; dependsOn?: ChangeId; followUpOf?: ChangeId; summary: string; references: string[]; key: string }): Async<ChangeId, "unavailable" \| "invalid">; openShaping({ projectId; title; ref: string; content: string; key: string }): Async<ShapingId, "unavailable" \| "invalid"> }`; `ShapingFacts { ofProject(projectId): Promise<{ id; title; status; changeIds: ChangeId[] }[]> }`; `HandoffInputs { contextDelivered(changeId): Promise<boolean>; enqueue({ projectId; sessionId; key; text }): Promise<void> }` | yes |
| Effect `reviews.follow-up` | new | outbox effect, key `finding:<findingId>`, payload `{ findingId: string }` | no |
| Migration `reviews` | new | tables `review_round`, `review_finding` (with `item_version`; JSON columns for verdicts, rebuttals, decisions, disposition), `review_budget (subject_key pk, budget_from int, attempt int, stuck_request_id null)`, `review_version (change_id pk, version)`; migration name `202612290000_reviews_create_tables` (deviation in apply, internal: renamed from `202612280000_…` so it sorts after the already-run `202612280000_shapings_source_content`) | no |

---

## Task 1: Contracts: ids and reviews.changed — implements 1

**Covers:** 1.1, 1.2, 1.3
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/contracts/src/kernel/ids.ts`, `packages/contracts/src/events/catalog.ts`, `packages/contracts/src/index.ts` (exports)
- Test: `packages/contracts/src/kernel/ids.test.ts`, `packages/contracts/src/events/catalog.test.ts`
- Modify: every exhaustive `switch` over `DomainEvent["type"]` that `bun run typecheck` reports

**Interfaces:** Produces `ReviewId`, `FindingId` and the `reviews.changed` event type (see Contracts).

- [ ] **Step 1:** Add the tests. `parseId("review","review-1")` and `parseId("finding","finding-1")` return ok. `EVENT_TYPES` has length 48 and contains `reviews.changed`. A `reviews.changed` sample `{ changeId, version: 1 }` type-checks as `DomainEvent`.
- [ ] **Step 2:** Run `bun test packages/contracts`. Expect FAIL.
- [ ] **Step 3:** Add `"review"` and `"finding"` to `ID_KINDS`, export `ReviewId` and `FindingId`, and add the catalog entry and key.
- [ ] **Step 4:** Run `bun run typecheck`. Add a `reviews.changed` case to each reported exhaustive switch; a no-op where the module ignores it.
- [ ] **Step 5:** Run `bun test packages/contracts` and `bun run typecheck`. Expect PASS.
- [ ] **Step 6:** Commit `feat(contracts): add review ids and reviews.changed event`.

---

## Task 2: Requests: notes-required options, withdraw, finding decisions — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `packages/requests/src/domain/request.ts` (option type), `packages/requests/src/validate/validate-request.ts`, `packages/requests/src/domain/answer.ts`, `packages/requests/src/server/commands.ts`, `packages/requests/src/server/requests-service.ts`, `packages/requests/src/store/*` (option JSON is stored as is, so only check it round-trips)
- Test: `packages/requests/src/validate/validate-request.test.ts`, `packages/requests/src/domain/answer.test.ts`, `packages/requests/src/server/commands.test.ts`, `packages/requests/src/domain/findings.test.ts`, `packages/requests/src/server/reads.test.ts`

**Interfaces:** Produces `requiresNotes` and `RequestsService.withdraw` (see Contracts).

- [ ] **Step 1:** Test "Option requiring notes": open a `scope-decision` with option `skip` `requiresNotes: true`. The stored request has the flag, and the other options read `false`.
- [ ] **Step 2:** Test "Option requiring notes needs notes": answering `skip` without notes gives `invalid-answer` and the request stays open; answering with notes `"accepted risk"` answers it with those notes.
- [ ] **Step 3:** Test "Application withdraws one request": `withdraw(r, "finding fixed")` withdraws it and publishes one `request.withdrawn`; a second call gives `request-closed`.
- [ ] **Step 4:** Test "Finding decision opens and answers like any scope decision": key `finding:f1:decision:1` opened twice gives one request with origin `{ phaseId: "review", phaseKind: "review", iteration: 1 }`, the main session as asker and the four options. Answering `new-change` publishes `request.answered`, and the answer Input has trigger `answer` and id `request:<id>:answer`.
- [ ] **Step 5:** In `findings.test.ts` and the gate read test, replace disposition `rebutted` with `rejected`.
- [ ] **Step 6:** Run `bun test packages/requests`. Expect FAIL on Steps 1–3.
- [ ] **Step 7:** Implement `requiresNotes` (Valibot `v.optional(v.boolean(), false)`). Change `shapeProblem(input)` to `shapeProblem(input, request)` so it can see the chosen option's `requiresNotes`; keep `invalid-answer` before `request-closed`. Implement `withdraw(id, reason)` as its own command: `request-closed` when answered or withdrawn (do not reuse `decideWithdraw`, which returns ok for closed requests), else the same write and event as `withdrawOpenOf`.
- [ ] **Step 8:** Run `bun test packages/requests`. Expect PASS.
- [ ] **Step 9:** Commit `feat(requests): notes-required options and single withdraw`.

---

## Task 3: Changes: incoming findings in the context Input — implements 3

**Covers:** 3.1, 3.2
**Difficulty:** Easy
**Blocked by:** none

**Files:**
- Modify: `packages/changes/src/server/ports.ts`, `packages/changes/src/server/deps.ts`, `packages/changes/src/server/start.ts`, `packages/changes/src/fakes/ports.ts`, `packages/changes/src/server/test-support.ts` (default fake)
- Test: `packages/changes/src/server/start.test.ts` (or the existing Start test file)

**Interfaces:** Produces the `IncomingFindings` port (see Contracts). `deps.incoming` defaults to `{ of: async () => [] }` in fakes.

- [ ] **Step 1:** Test "Incoming findings are delivered at Start". `FakeIncomingFindings.set(changeId, [f1])`, then Start: the context Input text ends with `## Incoming findings` and a line for `f1` (title, severity, location, origin change, reason, evidence, fix). A change with none has no such heading. The same holds for `ensureMainSession` after a failed open.
- [ ] **Step 2:** Run `bun test packages/changes`. Expect FAIL.
- [ ] **Step 3:** `deliverContext` reads `deps.incoming.of(change.id)` and appends the section through a pure `incomingText(findings)` beside `contextText`. Keep the key `change:<id>:context`.
- [ ] **Step 4:** Run `bun test packages/changes`. Expect PASS.
- [ ] **Step 5:** Commit `feat(changes): deliver incoming findings with the context package`.

---

## Task 4: Reviews package skeleton and store — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Create: `packages/reviews/package.json`, `packages/reviews/src/index.ts`, `src/fakes/index.ts`, `src/testing/index.ts`, `src/domain/round.ts`, `src/domain/finding.ts`, `src/domain/errors.ts`, `src/store/{schema,migrations,rows,review-repository,index}.ts`, `src/fakes/repository.ts`, `src/testing/repository-contract.ts`
- Create: `tests/repo/reviews-entries.test.ts`, `tests/repo/reviews-guard.test.ts` (copy the units versions and change the names)
- Modify: root `package.json` (add `"@livespec/reviews": "workspace:*"` beside `@livespec/units`), `bun.lock` (via `bun install`), and every `tsconfig`/lint path list that names `packages/units` (check with `grep -rn "packages/units" tsconfig*.json .oxlintrc.json tests/repo`)
- Test: `packages/reviews/src/store/repositories.test.ts`

**Interfaces:**
- Produces the domain types `Round`, `Finding`, `Disposition`, `Route`, `SubjectKey`, `subjectKeyOf(round)`, and `ReviewErrorCode` (see Contracts).
- Produces `ReviewRepository`:
  - `getRound(id)`, `roundsOfChange(changeId)`, `roundsOfSubject(key)`
  - `getFinding(id)`, `findingsOfChange(changeId)`, `findingsOfRounds(ids)`, `handedOff(projectId)`, `incoming(changeId)`, `withPendingDecision()`, `findingByDecisionRequest(requestId)`
  - `budget(subjectKey): Promise<{ budgetFrom: number; attempt: number; stuckRequestId?: RequestId } \| undefined>`, `saveBudget(subjectKey, budget)`
  - `insertRound`, `updateRound`, `insertFindings`, `updateFinding`
  - `bumpVersion(changeId): Promise<number>`, `version(changeId)`
- Produces `ReviewRepositoryFactory = (db: Kysely<ReviewsTables>) => ReviewRepository`, `reviewsMigrations: ModuleMigrations` (module `reviews`), `sqliteReviewRepositories` and `inMemoryReviewRepositories`.

- [ ] **Step 1:** Write `tests/repo/reviews-entries.test.ts`: the three entries import, and the runtime deps are exactly the five allowed. Write `reviews-guard.test.ts`: the domain purity scan.
- [ ] **Step 2:** Write `describeReviewRepositoryContract(name, factory)` covering:
  - round insert and get
  - `roundsOfSubject` across iterations
  - findings insert, then get and update with the JSON fields round-tripping
  - `handedOff` returns only `moved-to-change`, `new-change` and `needs-shaping`
  - `incoming` returns `moved-to-change` and `new-change` targeting the change
  - `withPendingDecision` and `findingByDecisionRequest`
  - `budget` and `saveBudget` round-trip
  - `itemVersion` starts at 1 and is stored as given
  - `bumpVersion` increments from 1
- [ ] **Step 3:** Run `bun test tests/repo/reviews-* packages/reviews`. Expect FAIL.
- [ ] **Step 4:** Scaffold the package from `packages/units`. Write the migration `202612290000_reviews_create_tables` (renamed in apply, see Contracts):
  - `review_round`: id pk, project_id, change_id, phase_id, phase_kind, iteration, subject_unit_id null, persona null, number, reviewer_session, advisory int, head_sha, state, summary null, opened_at, completed_at null, plus an index on (change_id, phase_id).
  - `review_finding`: id pk, round_id, change_id, project_id, severity, category, title, location json, evidence, fix, route json, item_version int, verdicts json, rebuttals json, decisions json, choice null, disposition json null, disposition_kind null, target_id null, plus indexes on (change_id), (project_id, disposition_kind) and (target_id).
  - `review_budget (subject_key pk, budget_from, attempt, stuck_request_id null)`.
  - `review_version`.
- [ ] **Step 5:** Run the same tests. Expect PASS for both repositories.
- [ ] **Step 6:** Commit `feat(reviews): package skeleton, domain types and store`.

---

## Task 5: Reviews pure rules — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4
**Difficulty:** Hard
**Blocked by:** Task 4

**Files:**
- Create: `packages/reviews/src/domain/route.ts`, `validate-finding.ts`, `dispose.ts`, `rounds.ts`, `clean.ts`
- Test: the `*.test.ts` file beside each

**Interfaces:**
- Produces `route(input: { category; severity; path?: string; subject: ReviewSubject; units: { unitId; files: string[] }[] }): { route: Route; severity: Severity }`.
- Produces `validateFindings(items: unknown[]): { valid: { index; value: NewFinding }[]; refused: ItemRefusal[] }`.
- Produces `decideDisposition(finding, item, facts): Result<Disposition, ItemRefusal["code"]>`, with facts `{ targetChange?: ChangeFact; originProjectId; originChangeId; commitVerified?: boolean; refVersion?: number; answeredUnrecorded: boolean }`.
- Apply deviation (internal): facts also carry `at: string`; `ChangeFact` lives in `domain/change-fact.ts`; `decideOpen` refusal details are `{ requestId?: RequestId; findingIds?: FindingId[] }`; domain validation uses hand-written guards instead of Valibot because the domain purity guard allows only `@livespec/contracts` imports.
- Produces `decideOpen(input: { prior: Round[] (same subject key, ordered); priorFindings: Finding[]; cap: number; budget: { budgetFrom: number; attempt: number; stuckRequestId?: RequestId }; stuckAnswer?: "continue" \| "not-continue" \| "pending" }): { kind: "open"; number; budget } \| { kind: "refuse"; code; details } \| { kind: "raise-stuck"; key: string; rounds: number; budget }` (the caller saves the returned budget; after `raise-stuck` it stores the request id).
- Produces `evaluatePhase(input: { phase: { id; checks: string[] }; iteration; rounds: Round[]; findings: Finding[]; head: string }): ReviewIssue[]`.

- [ ] **Step 1:** Routing tests, from the spec scenarios "Each finding kind routes by the rules", "Unit round findings route to their unit" and "Directory entry matches". Also: a leading `./` is stripped before matching, and the first matching unit in plan order wins.
- [ ] **Step 2:** Validation tests:
  - the batch where item 1 has empty evidence gives a refusal at index 1 with path `evidence`
  - "Paths are normalised and bounded": `./src/a.ts` → `src/a.ts`; `/etc/passwd` and `../x.ts` give `invalid-finding` at `location.path`
  - an unknown severity is refused
- [ ] **Step 3:** Disposition tests, from the "Closing findings" scenarios: "Refusals per rule", "Bad link targets are refused", "Fixed needs a green Verify after the commit" (facts `commitVerified` false, then true) and "Revised spec item fixes a spec finding". Also a commit before the review (ancestor of the round's `headSha`) and a commit no receipt covers give `fix-not-verified`; the refusal order; `decision-pending` for `rejected` and `moved-to-change` while pending or answered-unrecorded, while `fixed` is allowed; a reference fix is refused when the cited version is ≤ the stored version or > `refVersion`.
- [ ] **Step 4:** Round tests:
  - numbering across iterations
  - `round-open`
  - `previous-round-open-findings` lists the open `nit`
  - a cap of 3: the 4th open gives `raise-stuck` with key `<subjectKey>:3:1`
  - pending gives the same id (refuse with `review-rounds-exhausted` and the id)
  - `continue` opens round 4 and the budget restarts from it
  - `not-continue` raises `:3:2`
- [ ] **Step 5:** `evaluatePhase` tests:
  - "Spec review findings block define"
  - "A phase without a review is not blocked"
  - "New commit makes the review stale" (only when the checks include `review-clean`)
  - "Findings of an earlier iteration still count"
  - `review-missing` when `review-clean` is listed and no completed whole-change round exists in the iteration
  - unit rounds are never stale
- [ ] **Step 6:** Run `bun test packages/reviews/src/domain`. Expect FAIL.
- [ ] **Step 7:** Implement the five pure modules (no clock, no ids; callers pass `at` and ids).
- [ ] **Step 8:** Run the tests and `bun test tests/repo/reviews-guard.test.ts`. Expect PASS.
- [ ] **Step 9:** Commit `feat(reviews): routing, validation, disposition and round rules`.

---

## Task 6: Reviews service: rounds, findings, verdicts, closing — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4, 6.5
**Difficulty:** Hard
**Blocked by:** Task 5

**Files:**
- Create: `packages/reviews/src/server/{ports,deps,run-command,reviews-service,rounds,findings,closing,test-support}.ts`, `packages/reviews/src/fakes/ports.ts`
- Test: `packages/reviews/src/server/{rounds,findings,closing}.test.ts`, `packages/reviews/src/fakes/ports.test.ts`

**Interfaces:**
- Consumes the Task 5 functions and the Task 4 repository.
- Produces `createReviewsService(deps: ReviewsServiceDeps): ReviewsService`, with `ReviewsServiceDeps = { db; repos; changes: ChangeFacts; heads: ChangeHeads; unitFiles: UnitFiles; fixEvidence: FixEvidence; limits: ReviewLimits; reviewRequests: ReviewRequests; decisions: FindingDecisions; followUp: FollowUpWork; shapings: ShapingFacts; handoff: HandoffInputs; clock; ids; bus; logger; tracer }`.
- Produces a `Fake*` class for every port, each with `set…` hooks.

- [ ] **Step 1:** Rounds tests, from "Round pinned to the head", "Personas are separate subjects", "Closed change cannot be reviewed", "Invalid subject is refused", "Rounds count across iterations", "Fourth round raises Stuck", "Continue restarts the budget" and "Another answer keeps the cap".
- [ ] **Step 2:** Findings tests:
  - "Batch answered per item"
  - "Paths are normalised and bounded" (through the service)
  - a reference location stores `FixEvidence.refVersion` at submit; an unresolved reference is refused at `location.ref`
  - "Submitting after completion is refused"
  - "Unit review event" and "Whole-change review event" (`review.finished` payload)
  - "Write publishes the version" (`reviews.changed`, version 1 then 2)
  - a 50-item batch is one transaction (one `reviews.changed`)
- [ ] **Step 3:** Verdict and rebuttal tests: "Refuted finding stays open", "Verdicts in one batch", "Later verdict replaces the earlier one" and "Rebuttal is evidence only", plus per-item `finding-closed` on a closed finding, `invalid-verdict` for an empty reason and `invalid-rebuttal` for empty evidence; one batch is one transaction.
- [ ] **Step 4:** Closing tests:
  - "Advisory reviewer findings must be closed"
  - "Linked to an open change without approval": no request is opened and `incoming(c9)` has `f1`
  - "Fixed while the decision is pending": the decisions fake records a withdrawal after commit
  - "Linked to a running change": the handoff fake has key `finding:f1:handoff` when `contextDelivered` is true
  - "Failed handoff keeps the disposition": the logger records a warning naming `f1`
- [ ] **Step 5:** Run `bun test packages/reviews/src/server`. Expect FAIL.
- [ ] **Step 6:** Implement `run-command.ts` after `packages/units/src/server/run-command.ts`: `transact`, the version bump, `recordEvent`, then `publishAfterCommit`. Wrap each command in `traced(tracer, "reviews.<name>", { "change.id": … })`. Ports are called outside the transaction, before it for facts and after commit for withdrawals and handoffs. A finding's `itemVersion` is raised only when its title or indexed text (location, evidence, fix, disposition) changes. `openRound` loads and saves `review_budget` in its transaction and calls `ReviewRequests.raiseStuck` after commit, then stores the request id.
- [ ] **Step 7:** Run the tests. Expect PASS.
- [ ] **Step 8:** Commit `feat(reviews): rounds, findings, verdicts and closing`.

---

## Task 7: Reviews service: finding decisions — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4
**Difficulty:** Hard
**Blocked by:** Task 6

**Files:**
- Create: `packages/reviews/src/server/{decisions,lifecycle,effect-handlers}.ts`
- Test: `packages/reviews/src/server/{decisions,lifecycle,effect-handlers}.test.ts`

**Interfaces:**
- Produces `ReviewsService.requestFindingDecision`.
- Produces `attachReviewsLifecycle(deps, service): () => void`, which subscribes to `request.answered` and `request.withdrawn` and returns the unsubscribe.
- Produces `reviewEffectHandlers(deps): Record<"reviews.follow-up", EffectHandler>`.
- Produces `ReviewsService.resumeDecisions`.
- Apply deviations (internal): `attachReviewsLifecycle(deps)` takes no service; a pure `findingDecisionContent(req, mainSession?)` builds the request content (ask, labels, `requiresNotes`, asker) and the Task 9 `findingDecisionsOf` adapter MUST use it; `Written.effects` lets a write enqueue outbox effects in its transaction; the handoff moved to `server/handoff.ts`.

- [ ] **Step 1:** Decision tests:
  - "Unhandled finding goes to the user": the decisions fake gets ask `Finding: <title>`, the four options with labels `Fix in this change`, `New change`, `Open a Shaping` and `Skip`, `skip` `requiresNotes`, and key `finding:f1:decision:1`
  - "Pending decision is not repeated" (`decision-pending`)
  - `finding-closed`
  - an invalid name or empty reason gives `invalid-decision`
- [ ] **Step 2:** Lifecycle tests:
  - "New change from the user's choice": the effect runs, the follow-up fake has `dependsOn` `c1`, the summary holds only the title and reasons, references `finding:f1`, and the disposition is `new-change`
  - `followUpOf` when the origin change is closed
  - "Skip is a deliberate full skip"
  - "Fix here keeps the finding open", re-routed to `reopen-unit` when the file matches
  - "Withdrawal leaves the finding open"
  - "Answered decision guards the finding until recorded"
  - "Effect on a closed finding creates nothing"
  - "A failed creation is retried": the handler throws on `unavailable`, and the dispatcher retry succeeds
  - "Target started before the disposition is recorded": the handoff is enqueued when `contextDelivered` is true
  - a decision with no main session opens without an asker
  - an accepted edge: `fixed` between creation and recording leaves the created change and records nothing (documented in D7)
  - no handoff when `contextDelivered` is false (the Start half of "A new change gets the finding once" is proven in Task 9)
- [ ] **Step 3:** Recovery test, "Crash before recording is recovered": run `resumeDecisions` twice. One change is created and the finding is closed.
- [ ] **Step 4:** Run `bun test packages/reviews/src/server`. Expect FAIL.
- [ ] **Step 5:** Implement:
  - The lifecycle looks up `findingByDecisionRequest(requestId)`, ignores other requests, and reads the option and notes through `FindingDecisions.answered([id])`.
  - The answer handler records `{ answered, notes }` on the decision and, for `new-change` or `shaping`, enqueues effect `reviews.follow-up` (key `finding:<id>`) in the same `transact`.
  - The effect handler re-reads the finding (closed → return), calls `FollowUpWork` with key `finding:<id>`, then records the disposition in its own transaction, then makes the handoff check.
  - `resumeDecisions` reads `withPendingDecision()` and `decisions.answered(ids)`, then applies each answer through the same handler.
- [ ] **Step 6:** Run the tests. Expect PASS.
- [ ] **Step 7:** Commit `feat(reviews): finding decisions with follow-up effects`.

---

## Task 8: Reviews reads, adapters and item source — implements 8

**Covers:** 8.1, 8.2, 8.3, 8.4, 8.5
**Difficulty:** Normal
**Blocked by:** Task 6

**Files:**
- Create: `packages/reviews/src/server/{reads,adapters,item-source}.ts`
- Test: `packages/reviews/src/server/{reads,adapters,item-source}.test.ts`

**Interfaces:**
- Produces `listFindings`, `listDeferredFindings` and `incomingFindings`.
- Produces `exitCheck.issues({ change, phase, iteration })`, which matches `PhaseExitCheck` structurally: the change is read by `change.id`, and `ChangeHeads` supplies `head`.
- Produces `reviewFindings.ofPhase(q)`, which matches `requests`' `ReviewFindings`.
- Produces `unitReviews.ofChange(id)`, which matches `units`' `UnitReviews`.
- Produces `findingItemSource: ItemSource<ReviewsTables>` (name `reviews`, eventTypes `["reviews.changed"]`).

- [ ] **Step 1:** Read tests:
  - "One read for the Ship gate": count queries with a Kysely log hook; the count for 1 finding equals the count for 3 and for 50, and an unknown change gives `[]`
  - "Who owns it and when"
  - "Lost hand-off is flagged"
  - "Merged target drops the row"
  - "Shaping outcomes"
  - each facts port is called once per `listDeferredFindings`
- [ ] **Step 2:** Adapter tests:
  - "Gate sees dispositions"
  - "A running review blocks the gate" (entry `round:<id>`, severity `major`)
  - "Open unit round is not clean"
  - "Whole-change finding reopens the unit"
  - exit check: "Spec review findings block define" and a return that keeps the iteration-1 finding
- [ ] **Step 3:** Item source tests:
  - "Finding resolves as evidence"
  - "Unrelated writes do not stale a decision": after a second write that does not touch `f1`, the op for `f1` carries the same `version` as before.
- [ ] **Step 4:** Run `bun test packages/reviews/src/server`. Expect FAIL.
- [ ] **Step 5:** Implement the reads with `findingsOfChange` plus `roundsOfChange` (2 queries). Build the adapters from `evaluatePhase` and the repository. The item source upserts every finding of the change at its stored `itemVersion` (one query); it never reads the references tables.
- [ ] **Step 6:** Run the tests. Expect PASS.
- [ ] **Step 7:** Commit `feat(reviews): reads, port adapters and finding item source`.

---

## Task 9: Composition root wiring — implements 9

**Covers:** 9.1, 9.2, 9.3, 9.4
**Difficulty:** Hard
**Blocked by:** Task 2, Task 3, Task 7, Task 8

**Files:**
- Create: `apps/web/src/lib/server/composition/wire-reviews.ts`, `apps/web/src/lib/server/composition/reviews-adapters.ts`
- Modify: `apps/web/src/lib/server/composition/{compose.ts,wire.ts,tokens.ts,requests-adapters.ts,units-adapters.ts,wire-requests.ts,wire-units.ts,wire-shapings.ts,changes-adapters.ts}`, `apps/web/package.json` (add `@livespec/reviews` `workspace:*`), `tests/web/support/app-modules.ts`, `tests/web/support/sessions.ts`
- Test: `tests/web/composition/reviews.test.ts`, `tests/web/composition/compose.test.ts`

**Interfaces:**
- Consumes `createReviewsService`, `reviewsMigrations`, `sqliteReviewRepositories`, `findingItemSource`, `attachReviewsLifecycle` and `reviewEffectHandlers` (Tasks 4–8).
- Produces `ReviewsToken`.
- Produces the adapters:
  - `changeFactsOf(store, changes listing)`
  - `changeHeadsOf(git, workspace)`
  - `unitFilesOf(store)`
  - `fixEvidenceOf(units store receipts, git, reference search)` (green merged finish receipt whose unit head is the sha or a descendant, via `GitPort` ancestry)
  - `reviewLimitsOf(changes, packs)` (`loops.review_rounds ?? 3`)
  - `reviewRequestsOf(requests, changes)` (Stuck options `continue`/`stop`)
  - `findingDecisionsOf(requests, changes)`
  - `followUpWorkOf(r)` (lazy `ChangesToken.create` and `ShapingsToken.open`, actor `user`, idempotency key passed through; `followUpOf` passed when set; priority = the origin change's priority, context `{ summary, references, notes: [] }`)
  - `shapingFactsOf(store)`
  - `handoffInputsOf(inputs, changes)`
  - `incomingFindingsOf(r)` for changes

- [ ] **Step 1:** Composition tests:
  - "Container from AppConfig" lists the `reviews` migration and the reviews service
  - "Data directory from before the reviews migrations"
  - "Review exit check is bound"
  - "Gates and units read the reviews"
  - "Follow-up effect handler is registered"
  - "Finding decisions resume at start"
  - "A new change gets the finding once" (end to end: decision answered `new-change`, dispatcher runs, the new change is started, its context Input holds the finding once)
  - resolving `ReviewsToken`, `RequestsToken`, `UnitsToken` and `ChangesToken` each first does not loop
  - a `reviews.changed` wakes the dispatcher (the follow-up runs without waiting for a poll), and a wake with no pending effect runs nothing
- [ ] **Step 2:** Run `bun test tests/web/composition`. Expect FAIL.
- [ ] **Step 3:** Wire everything:
  - register `reviewsMigrations` after `unitsMigrations`
  - bind `ReviewsToken` in `wire-reviews.ts`
  - replace the `noReviewFindings`/`noUnitReviews` defaults with lazy reviews adapters, keeping the `AppAdapters` overrides
  - append `reviewsExitCheck(r)` after the units check
  - add `findingItemSource` to the projector list
  - merge `reviewEffectHandlers` (resolving `ReviewsToken` lazily) into the handler map built in `wire-shapings.ts`, and subscribe `reviews.changed` → `dispatcher.wake()`
  - attach the lifecycle, run `resumeDecisions` before the dispatcher starts, and detach on dispose
  - every reviews↔changes/requests/units adapter is a lazy resolver, like `unitsExitCheck(r)`
- [ ] **Step 4:** Delete the `noReviewFindings` and `noUnitReviews` stubs if no test uses them; otherwise move them to the test support.
- [ ] **Step 5:** Run `bun test tests/web/composition`. Expect PASS.
- [ ] **Step 6:** Run `bun run check`. Expect PASS. Then run `bun run test:journeys:replay`. Expect PASS: no journey changes, because this change has no UI.
- [ ] **Step 7:** Commit `feat(web): wire the reviews module`.

---

## Scenario → test

**review-findings**
- Entries resolve → `tests/repo/reviews-entries.test.ts`
- Domain stays pure → `tests/repo/reviews-guard.test.ts`
- Round pinned to the head; Personas are separate subjects; Closed change cannot be reviewed; Invalid subject is refused; Rounds count across iterations → `packages/reviews/src/server/rounds.test.ts`
- Batch answered per item; Submitting after completion is refused; Paths are normalised and bounded → `packages/reviews/src/server/findings.test.ts` and `domain/validate-finding.test.ts`
- Each finding kind routes by the rules; Unit round findings route to their unit; Directory entry matches → `packages/reviews/src/domain/route.test.ts`
- Refuted finding stays open; Verdicts in one batch; Later verdict replaces the earlier one; Rebuttal is evidence only → `packages/reviews/src/server/findings.test.ts`
- Unit review event; Whole-change review event → `packages/reviews/src/server/findings.test.ts`
- Refusals per rule; Bad link targets are refused; Fixed needs a green Verify after the commit; Revised spec item fixes a spec finding → `packages/reviews/src/domain/dispose.test.ts` and `server/closing.test.ts`
- Advisory reviewer findings must be closed; Linked to an open change without approval → `packages/reviews/src/server/closing.test.ts`
- Unhandled finding goes to the user; Pending decision is not repeated → `packages/reviews/src/server/decisions.test.ts`
- New change from the user's choice; Skip is a deliberate full skip; Fix here keeps the finding open; Withdrawal leaves the finding open; Fixed while the decision is pending; Answered decision guards the finding until recorded; Effect on a closed finding creates nothing; A failed creation is retried; Crash before recording is recovered → `packages/reviews/src/server/lifecycle.test.ts` and `effect-handlers.test.ts`
- A minor finding blocks the next round → `packages/reviews/src/domain/rounds.test.ts`
- Fourth round raises Stuck; Continue restarts the budget; Another answer keeps the cap → `packages/reviews/src/server/rounds.test.ts`
- New commit makes the review stale; Findings of an earlier iteration still count → `packages/reviews/src/domain/clean.test.ts`
- Spec review findings block define; A phase without a review is not blocked → `packages/reviews/src/server/adapters.test.ts`
- Gate sees dispositions; A running review blocks the gate; Open unit round is not clean; Whole-change finding reopens the unit → `packages/reviews/src/server/adapters.test.ts`
- One read for the Ship gate → `packages/reviews/src/server/reads.test.ts`
- Who owns it and when; Lost hand-off is flagged; Shaping outcomes; Merged target drops the row → `packages/reviews/src/server/reads.test.ts`
- A new change gets the finding once → `tests/web/composition/reviews.test.ts`
- Target started before the disposition is recorded; Failed handoff keeps the disposition; Linked to a running change → `packages/reviews/src/server/lifecycle.test.ts` and `closing.test.ts`
- Finding resolves as evidence; Unrelated writes do not stale a decision → `packages/reviews/src/server/item-source.test.ts`
- Write publishes the version → `packages/reviews/src/server/findings.test.ts`
- Both repositories pass the contract → `packages/reviews/src/store/repositories.test.ts`

**requests**
- Option requiring notes → `packages/requests/src/validate/validate-request.test.ts`
- Option requiring notes needs notes → `packages/requests/src/domain/answer.test.ts`
- Application withdraws one request; Finding decision opens and answers like any scope decision → `packages/requests/src/server/commands.test.ts`
- Gate shows findings with dispositions (modified) → `packages/requests/src/server/reads.test.ts`
- Unchanged baseline scenarios → existing tests

**change-lifecycle**
- Incoming findings are delivered at Start → `packages/changes/src/server/start.test.ts`
- Unchanged baseline scenarios → existing tests

**domain-contracts**
- Review ids → `packages/contracts/src/kernel/ids.test.ts`
- Reviews changed event; Catalog is closed and complete (48) → `packages/contracts/src/events/catalog.test.ts`

**composition-root**
- Container from AppConfig (modified); Data directory from before the reviews migrations; Review exit check is bound; Gates and units read the reviews; Finding decisions resume at start; Follow-up effect handler is registered → `tests/web/composition/reviews.test.ts` and `compose.test.ts`
