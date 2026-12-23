# Shaping Review Requests Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** A submitted Shaping brief stores a real review request, and the user's answer approves the Shaping or requests changes, in one transaction.

**Architecture:** The Shapings unit opens and withdraws the request through `openInUnit` and `withdrawInUnit`. The answer runs the other way: `requests` calls its port `ReviewedShapings`, whose composition adapter opens one transaction on the app store and decides the Shaping through `@livespec/shapings/review`. A Shaping becomes a reference item whose version rises when the reviewed material changes.

**Tech Stack:** Bun, TypeScript, Kysely on SQLite, Valibot, `bun:test`.

## Global Constraints

- No migration, and no new external dependency. The only new workspace dependency is `@livespec/references` in `packages/shapings`.
- `requests` and `shapings` never import each other.
- Inside a transaction, read and write only through the unit's `trx`. Anything else deadlocks and shows up as a test timeout.
- No type assertion and no lint suppression in production code. No comment except JSDoc.
- Tests live in `packages/<name>/tests/`, `tests/web/` and `tests/repo/`, never under `src/`.
- Logs and errors in the outbox carry ids and codes only.
- TDD: run each new test and see it fail for the stated reason before implementing.
- Tests are named after their scenario where one exists (see "Scenario → test").

## Review Focus

- A refusal after the first change was created must leave no change → Tasks 4 and 5 refuse after writing.
- The adapter must read the Shaping limit before it opens the transaction → every adapter test runs on a real SQLite store, where the mistake is a timeout (Task 4).
- A double click on Approve → one approval and `request-closed`, not two sets of changes (Task 4).
- A Shaping with several open requests is declined → only its review is withdrawn, its question stays open (Task 5).
- A brief whose decisions or notes hold line breaks or are very long → stored and readable; only the ask is one line (Task 3).

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `REFERENCE_KINDS`, `KIND_PREFIXES` | modified | `"shaping"` after `"change"`; prefix `sh` | yes (`@livespec/references`) |
| `referenceVersion` | new | `(steps: readonly Pick<ShapingStep, "kind">[]) => number`: 1 + rows of kind `sources-added`, `related-issues-recorded`, `findings-recorded` | no |
| `shapingItemSource` | new | `ItemSource<ShapingsDb>`, name `shapings`, every `shaping.*` event type | yes (`@livespec/shapings`) |
| `ReviewContent` | new | `Readonly<{ ask: string; whyNow: string; briefing: readonly string[] }>` | yes (`@livespec/shapings`) |
| `reviewContent` | new | `(input: { title: string; round: number; brief: Brief; findings: readonly Finding[]; changeNames: ReadonlyMap<ChangeId, string> }) => ReviewContent` | no |
| `ShapingReviews<U>` | modified | `{ open(unit: U, req: { projectId: ProjectId; shapingId: ShapingId; version: number; round: number; content: ReviewContent; key: string }): Async<RequestId, "unavailable">; withdraw(unit: U, requestId: RequestId, reason: string): Promise<void> }` | yes (`@livespec/shapings`) |
| `ReviewDecisionRequest` | new | `Readonly<{ shapingId: ShapingId; requestId: RequestId; limit: number }>` | yes (`@livespec/shapings/review`) |
| `approveInUnit` | new | `<DB extends ShapingsDb>(deps: ShapingsServiceDeps<DB>, unit: UnitOfWork<DB, DomainEvent>, req: ReviewDecisionRequest) => Async<Shaping, ShapingErrorCode>`; span `shapings.approve` | yes (`@livespec/shapings/review`) |
| `requestChangesInUnit` | new | as above with `req: ReviewDecisionRequest & { note: string }`; span `shapings.requestChanges` | yes (`@livespec/shapings/review`) |
| `shapingVersionInUnit` | new | `<DB extends ShapingsDb>(deps: ShapingsServiceDeps<DB>, unit: UnitOfWork<DB, DomainEvent>, id: ShapingId) => Promise<number \| undefined>`; `undefined` for an unknown Shaping | yes (`@livespec/shapings/review`) |
| `ShapingsService` | modified | without `approve` and `requestChanges` (Task 5) | yes (`@livespec/shapings`) |
| `@livespec/shapings/review` | new | package export `./src/review/index.ts` | yes |
| `RequestState` | modified | adds `Readonly<{ stage: "changes-requested"; at: Date }>`; stored JSON `{ "stage": "changes-requested", "at": <epoch ms> }`, `is_open` 0 | yes (`@livespec/requests`) |
| `RequestErrorCode` | modified | adds `"shaping-refused"`, details `{ code: string; details?: Readonly<Record<string, unknown>> }` | yes (`@livespec/requests`) |
| `withdrawInUnit` | new | `(deps: InUnitDeps, unit: RequestUnit, id: RequestId, reason: string) => Promise<void>`; span `requests.withdrawInUnit` | yes (`@livespec/requests`) |
| `ReviewedShaping` | new | `{ version(id: ShapingId): Promise<number \| undefined>; approve(req: { shapingId: ShapingId; requestId: RequestId }): Async<void, string>; requestChanges(req: { shapingId: ShapingId; requestId: RequestId; note: string }): Async<void, string> }` | yes (`@livespec/requests`) |
| `ReviewedShapings` | new | `{ transact<T>(work: (unit: RequestUnit, shaping: ReviewedShaping) => Promise<T>): Promise<TransactResult<T, DomainEvent>> }` | yes (`@livespec/requests`) |
| `MainSessionOf` | modified | `+ ofShaping(shapingId: ShapingId): Promise<SessionId \| undefined>` | yes (`@livespec/requests`) |
| `UserAnswersDeps` | new | `RequestsServiceDeps & { readonly reviewedShapings: ReviewedShapings }`; the parameter of `createUserAnswers` | yes (`@livespec/requests/user`) |
| `RequestUnit` | modified (moved) | declared in `server/ports.ts`, re-exported from `server/deps.ts`; same shape. Changed during apply: `ReviewedShapings` in `ports.ts` names it, and `deps.ts` imports `ports.ts` | yes, shape unchanged |
| `ShapingsDepsToken` | new | `Token<ShapingsServiceDeps<AppDatabase>>`, exported from `wire-shapings.ts` | no |
| `requestUnitDepsOf` | modified (moved) | from `wire-requests.ts` to `composition/request-unit-deps.ts`; same signature. Changed during apply: `wire-shapings.ts` needs it, and importing it from `wire-requests.ts` would close a module cycle | no |
| `answerReview`, `requestReviewChanges` | new | `(deps: UserAnswersDeps, span: Span, id: RequestId, input: AnswerInput \| ChangesInput) => Promise<RequestResult<Request>>`, one input type each | no |
| `reviewedShapingsOf` | new | `(deps: { store: Store; clock: Clock; shapings: ShapingsServiceDeps<AppDatabase> }) => ReviewedShapings` | no |
| `shapingSessionOf` | new | `(sessions: Pick<SessionRepository, "listBySubject">) => Pick<MainSessionOf, "ofShaping">` | no |
| `shapingReviewsOf` | new, replaces `statelessShapingReviews` | `(requests: InUnitDeps, logger: Logger) => ShapingReviews<AppUnit>` | no |
| `BoardSeedPorts` | modified | `shapings` without `approve`; `+ approveReview(id: ShapingId): Promise<void>` | no |

---

## Task 1: Shapings as reference items — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/shapings/src/domain/reference-version.ts`, `packages/shapings/src/server/item-source.ts`, `packages/shapings/tests/domain/reference-version.test.ts`, `packages/shapings/tests/server/item-source.test.ts`
- Modify: `packages/references/src/domain/kinds.ts`, `packages/references/tests/domain/kinds.test.ts`, `packages/orchestrator/src/domain/target.ts`, `packages/shapings/src/index.ts`, `packages/shapings/package.json`, `bun.lock`, `tests/repo/shapings-entries.test.ts`, `apps/web/src/lib/server/composition/wire.ts`

**Interfaces:** Produces the kind `shaping`, `referenceVersion`, `shapingItemSource`.

- [ ] **Step 1:** In `kinds.test.ts` add "Shaping kind": `kindOf("sh")` and `kindOf("shaping")` are `"shaping"`; `parseReference("ref:shaping/s-1@2")` is `ok({ kind: "shaping", id: "s-1", version: 2 })`. Run `bun test packages/references` → FAIL. Add the kind and prefix → PASS. In `target.ts` delete the comment above `TARGET`; the parser itself is #232.
- [ ] **Step 2:** `reference-version.test.ts`: `[]` → 1; one of each raising kind → 4; `opened`, `activated`, `progress`, `brief-submitted`, `changes-requested`, `approved`, `declined` → 1. Implement `referenceVersion`.
- [ ] **Step 3:** `item-source.test.ts`, on a store with the `references`, `shapings` and shapings fakes migrations, `attachProjectors(store.db, [createReferencesProjector([shapingItemSource], (db) => db)])`, and the service of `setupShapings`-style deps; read the index with `createReferenceSearch(...).resolveMany`. Tests, one per scenario of "Shaping reference items", asserting `version`, `title`, `text`, `state` and `open` as the spec states. Run → FAIL, no such export.
- [ ] **Step 4:** Implement `shapingItemSource` on the pattern of `changeItemSource`: it reads the Shaping, its latest sources, findings and timeline through the unit. `text` is the titles of the latest issue sources, then the claims, joined by line breaks. `state` is `in review` when `state.review` is set, else the stage. `path` is empty. An unknown Shaping gives no operation.
- [ ] **Step 5:** Add `"@livespec/references": "workspace:*"` with `bun install`. In `shapings-entries.test.ts` the allowed list becomes four, and `requests` joins `FORBIDDEN`.
- [ ] **Step 6:** In `wire.ts` add `shapingItemSource` after `changeItemSource`.
- [ ] **Step 7:** Run `bun test packages/references packages/shapings packages/orchestrator tests/repo tests/web/composition` and `task lint:types` → PASS. Commit `feat(shapings): index Shapings as reference items (#195, #232)`.

---

## Task 2: Shaping reviews in the requests module — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Modify: `packages/requests/src/domain/request.ts`, `packages/requests/src/domain/validate-request.ts`, `packages/requests/src/domain/rounds.ts`, `packages/requests/src/domain/answer.ts`, `packages/requests/src/store/rows.ts`, `packages/requests/src/server/in-unit.ts`, `packages/requests/src/index.ts`, `packages/usage/src/store/facts-projector.ts`, `apps/web/src/lib/features/usage/domain/metric-groups.ts`
- Test: `packages/requests/tests/validate/validate-request.test.ts`, `packages/requests/tests/domain/{rounds,answer,open}.test.ts`, `packages/requests/tests/testing/repository-contract.ts`, `packages/requests/tests/server/in-unit.test.ts`, `packages/requests/tests/server/test-support.ts`, `packages/requests/tests/user/answers.test.ts`, `packages/usage/tests/store/facts-projector.test.ts`, the test of `metricGroups` under `tests/web/usage/`

**Interfaces:** Produces the `changes-requested` state and `withdrawInUnit`. Until Task 4 the user answers still go through `runCommand` for every kind.

- [ ] **Step 1:** Add `shapingReview(over, content)` to `test-support.ts`: kind `shaping-review`, subject Shaping `s-1`, no asker, no options, evidence `[{ kind: "shaping", id: "s-1", version: 1 }]`, key `shaping:s-1:review:1`; a second review in one test overrides the key, the subject and the evidence. Use it for the existing Shaping reviews of `answers.test.ts`, `open.test.ts` and `validate-request.test.ts`, which cite a document today.
- [ ] **Step 2:** `validate-request.test.ts`, "Shaping review cites only its Shaping": own Shaping → ok; Shaping `s-2` → `incomplete-request` with `missing: ["evidence"]`; own Shaping plus `doc()` → the same. FAIL, then implement in `contentMissing`, which needs the subject.
- [ ] **Step 3:** `rounds.test.ts`:
  - "Request changes closes a Shaping review": without an asker → state `{ stage: "changes-requested", at: now }`, one round `changes-requested` with the notes, event `request.changes-requested`, one Input with trigger `gate` `request:<id>:round:1`.
  - On the closed request, `decideRequestChanges`, `decideRevise` and `decideDiscuss` are `request-closed`, and `decideWithdraw` is unchanged.
  - A Define gate still ends `{ stage: "open", awaitingRevision: true }`.

  `answer.test.ts`: approving a Shaping review plans `inputs: []`; answering a closed one is `request-closed`.

  `answers.test.ts`, "Shaping review answer carries gate": give the review asker `sh-1` and use Request changes; a second review, asked by `sh-2` and approved, queues no Input.
- [ ] **Step 4:** Implement both decisions. `decideRequestChanges` skips the `no-asker` check and picks the closed state when `r.kind === "shaping-review"`; `decideAnswer` plans no Input for that kind.
- [ ] **Step 5:** Add a `changes-requested` request to the round-trip and `listWaiting` tests of `repository-contract.ts`, then extend `StateSchema`, `stateToJson` and `parseState`.
- [ ] **Step 6:** `in-unit.test.ts`: "Shaping review opens inside a unit" (single option `approve`, event names the Shaping), "Withdrawal commits with the caller", "Closed or unknown request" (no event, stored version unchanged). "Gate kinds are rejected" keeps its Define gate. Implement: the guard of `openInUnit` lets `shaping-review` through, and `withdrawInUnit` applies `decideWithdraw` with `writeOutcome`. Update the doc comment of `openInUnit`; export `withdrawInUnit`.
- [ ] **Step 7:** `facts-projector.test.ts`, "Closed review and withdrawal end the waiting", with the times of the spec. Implement: `request.withdrawn` sets `answered_at` when it is null, and `request.changes-requested` does so only `where kind = 'shaping-review'`. In `metricGroups` the "Waiting for you" value reads `<n> closed in <time>, <m> open`, because the count now includes requests nobody answered.
- [ ] **Step 8:** Run `bun test packages/requests packages/usage tests/repo tests/web` and `task lint:types` → PASS. Commit `feat(requests): close a Shaping review on Request changes and open it in a unit (#195)`.

---

## Task 3: Review decisions in the shapings module — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Hard
**Blocked by:** Task 1

**Files:**
- Create: `packages/shapings/src/domain/review-content.ts`, `packages/shapings/src/review/index.ts`, `packages/shapings/src/review/decisions.ts`, `packages/shapings/tests/domain/review-content.test.ts`, `packages/shapings/tests/review/decisions.test.ts`
- Modify: `packages/shapings/package.json`, `packages/shapings/src/index.ts`, `packages/shapings/src/domain/review-guard.ts`, `packages/shapings/src/server/ports.ts`, `packages/shapings/src/server/run-command.ts`, `packages/shapings/src/server/commands.ts`, `packages/shapings/src/server/approve.ts`, `packages/shapings/tests/fakes/ports.ts`, `packages/shapings/tests/fakes/migrations.ts`, `packages/shapings/tests/fakes/ports.test.ts`, `packages/shapings/tests/server/test-support.ts`, `packages/shapings/tests/server/commands.test.ts`, `packages/shapings/tests/server/reads.test.ts`, `apps/web/src/lib/server/composition/shapings-adapters.ts`, `tests/web/dev-fixture/board-seed.test.ts`, `tests/repo/shapings-entries.test.ts`, `tests/repo/shapings-guard.test.ts`

**Interfaces:** Consumes `referenceVersion`. Produces `ReviewContent`, the new `ShapingReviews` and the `review` entry. The service keeps `approve` and `requestChanges` until Task 5.

- [ ] **Step 1 (content):** `review-content.test.ts`, one test per scenario of "Review request content", plus "an existing change without a name is shown by its id" and "text with line breaks is kept in the briefing". Implement `reviewContent` with these fixed texts:
  - ask: `Approve the brief of Shaping "<title>"?`, or `Close Shaping "<title>" without a change?`
  - whyNow: `Round <n>: the brief proposes <c> change(s) and amends <a>`, or `Round <n>: the brief proposes no change`; `change` or `changes` by number.
  - briefing, in this order: `Decision: <text>`; per proposed change `Change <base> (<priority>): <intent>` followed by the lines `Scope: `, `Out of scope: `, and when not empty `Affects: `, `Constraints: `, `Open questions: `, `Depends on: `, `Covers: #<n>, …`; `Amend <name>: <note>` with its `Covers: ` line; `No change: <reason>`; `Finding (<status>): <claim>`.
- [ ] **Step 2 (port and fake):** Change `ShapingReviews`. The fake table `shapingfake_review` gains `version integer not null`, `content text not null`, `state text not null` and `reason text`; `opened()` returns them. `withdraw` updates only an open row. Fake test: "Withdrawing twice changes nothing". `statelessShapingReviews` and the stub in `board-seed.test.ts` get a `withdraw` that does nothing, until Task 5.
- [ ] **Step 3 (submit and decline):** `commands.test.ts`:
  - "brief opens the review" also asserts state `open`, version 1, and a content whose ask names the title; after a finding was recorded first, version 2.
  - "decline during review" also asserts the request withdrawn with `not needed`.
  - "Failed withdrawal keeps the Shaping in review": `withdraw` throws `down` → `decline` rejects with `down`; still in review; the row is open; nothing published.
  - Declining a Shaping that is not in review calls no `withdraw`.

  Implement: `submitBrief` reads findings, timeline and `changes.stages` of the brief's existing changes through the unit; `decline` withdraws in `Prepared.write` when the Shaping was in review.
- [ ] **Step 4 (entry):** Extract the body of `runCommand`'s transaction into `commandInUnit(ctx: UnitCtx<DB>, span: Span, id: ShapingId, prepare): Promise<ShapingResult<Shaping>>`, which throws `Rollback` as today; export `prepareApproval` from `approve.ts` and the preparation of `requestChanges` from `commands.ts`. `decisions.ts` builds the `UnitCtx` with actor `user` and the given limit, checks the request id with `checkAnsweredReview(shaping: Shaping, requestId: RequestId)` (in `review-guard.ts`: `not-in-review` when `review.requestId` differs) only after `checkReviewDecision` passed, so a closed Shaping still answers `shaping-closed`, runs `commandInUnit` and turns a `Rollback` into its refusal. The refusal order stays that of `checkReviewDecision`. Doc comments say that a refusal may have written and that the caller rolls back and publishes.
- [ ] **Step 5 (entry tests):** Add to `test-support.ts` `approveReview(deps, id, requestId?)` and `requestReviewChanges(deps, id, note, requestId?)`, generic over `DB extends ShapingsDb`: read the limit and the stored review's request id (the placeholder id `no-review` when there is none, so the Shaping answers `not-in-review`), `transact`, throw on a refusal so the unit rolls back, publish after commit, return the `Result`. `decisions.test.ts`:
  - "Another request does not decide the Shaping" → `not-in-review`.
  - "Late review answer after decline" → `shaping-closed`.
  - "A refused creation leaves nothing" with `refuseOn(1, …)` → `change-refused` naming `create:1`; no change, no effect, no event, request open.
  - "Events are recorded in order": `change.created`, `shaping.approved`, `shaping.activated`.
  - `shapingVersionInUnit`: 1 after open, 2 after a finding, `undefined` for an unknown id.
  - "Every command writes in one transaction" for both decisions, with `failOn("shaping_board")`.
  - Both spans carry `shaping.id`, and `error.code` on a refusal.
- [ ] **Step 6 (guard):** Add the export `"./review"`. `shapings-entries.test.ts` imports it. In `shapings-guard.test.ts` add `findReviewEntryImports(files)`, modelled on `findUserEntryImports`, allowing `packages/shapings/` and `apps/web/src/lib/server/composition/`; it scans the production files of `packages/` and `apps/web/src`. Cases: the repository is clean; a file under `packages/mcp/src/` with a static import, a dynamic import, a re-export and a path into `shapings/src/review/` is reported.
- [ ] **Step 7:** Run `bun test packages/shapings tests/repo tests/web` and `task lint:types` → PASS. Commit `feat(shapings): decide a review inside the caller's transaction (#195)`.

---

## Task 4: The answer decides the Shaping — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Hard
**Blocked by:** Task 2, Task 3

**Files:**
- Create: `packages/requests/src/server/review-answers.ts`, `packages/requests/tests/user/review-answers.test.ts`, `apps/web/src/lib/server/composition/reviewed-shapings.ts`, `tests/web/composition/reviewed-shapings-adapter.test.ts`
- Modify: `packages/requests/src/domain/request.ts`, `packages/requests/src/server/ports.ts`, `packages/requests/src/server/deps.ts`, `packages/requests/src/server/input-effect.ts`, `packages/requests/src/user/answers.ts`, `packages/requests/src/user/index.ts`, `packages/requests/tests/fakes/ports.ts`, `packages/requests/tests/fakes/index.ts`, `packages/requests/tests/server/test-support.ts`, `packages/requests/tests/server/input-effect.test.ts`, `packages/requests/tests/user/answers.test.ts`, `apps/web/src/lib/server/composition/requests-adapters.ts`, `apps/web/src/lib/server/composition/wire-requests.ts`, `apps/web/src/lib/server/composition/wire-shapings.ts`

**Interfaces:** Consumes the `review` entry, `changes-requested`. Produces `ReviewedShapings`, `reviewedShapingsOf`, `shapingSessionOf`, and `ShapingsDepsToken` (module-private to the composition folder).

- [ ] **Step 1 (ports and fake):** Add the port types. `UserAnswersDeps` is declared in `server/deps.ts` and re-exported by `user/index.ts`, so `review-answers.ts` imports nothing from `user/`. The doc comment of `transact` says that `work` must throw to roll back a refusal, and may read only through the unit. `FakeReviewedShapings(db, clock)` runs a real transaction; it holds `versions` (1 for a Shaping not set, like `FakeEvidenceResolver`), records `decisions: { kind: "approve" | "request-changes"; shapingId; requestId; note? }[]`, records one `shaping.approved` or `shaping.step-recorded` event on the unit per decision, can `refuse(code, message, details)` after recording, and restores `decisions` on a throw. `setupRequests` returns `deps` with the fake added, typed `UserAnswersDeps`. `FakeMainSessionOf` gets `setShaping` and `ofShaping`.
- [ ] **Step 2:** `review-answers.test.ts`, one test per scenario of "Shaping review decides its Shaping". Specifics:
  - "Source added before the answer is stale": raise `versions` for `s-1` while `FakeEvidenceResolver` keeps version 1.
  - "Failed request write undoes the Shaping": `create trigger fail_write before update on request begin select raise(abort, 'boom'); end`.
  - "Refused creation keeps both codes": details equal `{ code: "change-refused", details: { step: "create:1", code: "invalid-change" } }`.
  - "Concurrent review answers": `Promise.all` of an approve and a Request changes.
  - An invalid answer, a closed request and an unknown request never reach the fake: `decisions` stays `[]`.
  - "Request changes closes a Shaping review": the fake recorded one change request with the notes; `listWaiting` is `[]`; a later `answer`, `requestChanges`, `service.revise`, `discuss` and `service.withdraw` are each `request-closed`.
  - The draft is cleared after a success and kept after `shaping-refused`.

  Run → FAIL.
- [ ] **Step 3:** Implement `review-answers.ts`. Both commands share one function that, inside `deps.reviewedShapings.transact`, reads the request through `unitRepo`, computes `contentVersion(request.revision, …)` from the bound Shaping's version (`missing` when undefined), decides with `decideAnswer` or `decideRequestChanges`, runs the Shaping decision, then `writeOutcome`. A refusal by the domain is returned, since nothing was written; a refusal by the Shaping throws `ReviewRefused` and is caught outside. Then `publishAfterCommit` and `clearDraft`.
- [ ] **Step 4:** In `user/answers.ts`, `answer` and `requestChanges` read the stored request once and take the review path when its kind is `shaping-review`; an unknown id stays `request-not-found`. Move "Shaping review answer carries gate" from `answers.test.ts` to the new file, without askers and with the sessions set on `FakeMainSessionOf`.
- [ ] **Step 5:** `recipientOf` in `input-effect.ts` uses `ofShaping` for a Shaping subject without an asker. Test "Shaping review notes reach the current session": the session is set to `sh-1`, changed to `sh-2` before `runInputs()` → one Input for `sh-2`.
- [ ] **Step 6 (adapters):** `reviewed-shapings-adapter.test.ts` on a real store with a Shaping in review:
  - `transact` hands out the Shaping's current version; `approve` commits the changes together with a row written through the unit;
  - work that throws after `approve` leaves neither;
  - the limit is read before the transaction: a limit port that queries the store does not time out;
  - `shapingSessionOf`: the newest session; a failed newest session is returned; a closed newest one gives `undefined`; scouts are ignored; no session gives `undefined`.
- [ ] **Step 7:** Implement both adapters in `reviewed-shapings.ts`. Split `bindShapings`: a `ShapingsDepsToken` singleton holds the deps, and the service is built from it. The `UserAnswersToken` factory passes `{ ...r.resolve(RequestsDepsToken), reviewedShapings: reviewedShapingsOf({ store, clock, shapings: r.resolve(ShapingsDepsToken) }) }`; `requestsDeps` must not mention Shapings beyond the session lookup. It merges `shapingSessionOf(sqliteSessionRepository(store))` into `mainSessions`. Add "Any resolution order" to the adapter test on the wired app of `app-setup.ts`: resolve `ShapingsToken`, `RequestsToken` or `UserAnswersToken` first, then resolve the other two → no throw. Task 5 extends it with the approvals.
- [ ] **Step 8:** Run `bun test packages/requests tests/web/composition tests/repo` and `task lint:types` → PASS. Commit `feat(requests): let the answer to a Shaping review decide the Shaping (#195)`.

---

## Task 5: Real review requests, end to end — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4
**Difficulty:** Hard
**Blocked by:** Task 4

**Files:**
- Create: `tests/web/composition/shaping-reviews.test.ts`
- Modify: `apps/web/src/lib/server/composition/shapings-adapters.ts`, `apps/web/src/lib/server/composition/wire-shapings.ts`, `packages/mcp/src/tools/shaping-agent.ts`, `packages/shapings/src/server/shapings-service.ts`, `packages/shapings/src/server/commands.ts`, `packages/shapings/src/server/approve.ts`, `packages/shapings/tests/server/{approve,commands,effect-handlers,reads}.test.ts`, `tests/repo/shapings-entries.test.ts`
- Modify: `apps/web/src/lib/features/dev-fixture/server/board-seed.ts`, `apps/web/src/lib/features/dev-fixture/server/board-seed-steps.ts`, `apps/web/src/lib/features/dev-fixture/server/board-seed-ports.ts`, `tests/web/dev-fixture/board-seed.test.ts`, `tests/web/composition/support/app-setup.ts`, `tests/web/composition/wire.test.ts`, `tests/web/composition/effects.test.ts`, `tests/web/composition/issue-links.test.ts`, `tests/web/composition/shaping-sessions.test.ts`, `tests/web/composition/reviewed-shapings-adapter.test.ts`

**Interfaces:** Consumes everything above.

- [ ] **Step 1:** Add `answerReview(app, shapingId, answer: "approve" | { notes: string })` to `app-setup.ts`: read the Shaping's review request id, read the request, answer through `UserAnswersToken` with its content version, return the `Result`. Write `shaping-reviews.test.ts` on `createWorld` and `wireSessions` of `tests/web/support/sessions.ts` (`app-setup.ts` has no sessions tables), with one test per scenario of "Shaping review wiring", and "declining keeps the Shaping's open question". For "A failure on either side leaves both unchanged", run the four actions against a trigger on `request` and one on `shaping` (`before insert` and `before update`), as `requests-in-unit.test.ts` does; compare the Shaping, its timeline, `listByItem`, `listChanges` and `store_effects`. Run → FAIL, because the stateless adapter stores no request.
- [ ] **Step 2:** Implement `shapingReviewsOf`: `openInUnit` with subject and single evidence `{ kind: "shaping", id, version }`, no asker, each briefing line as a claim citing the same reference, `ifNotAnswered: { blocking: true, onLater: "The Shaping stays in review" }`, and the key. A refusal logs its code with the Shaping id and answers `unavailable`. `withdraw` is `withdrawInUnit`. Delete `statelessShapingReviews`. End the description of `submit_shaping_brief` at "no change is needed." and add "The user answers the returned review request."
- [ ] **Step 3:** Remove `approve` and `requestChanges` from the service and the parts only they used. Move their tests to `approveReview` and `requestReviewChanges` with unchanged assertions, except: "an agent cannot approve" becomes an agent's decline, "Refusals keep the version" uses an agent's decline, and the traced refusal is `amend-not-allowed`. `shapings-entries.test.ts` asserts that `createShapingsService(...)` has neither key.
- [ ] **Step 4:** `BoardSeedPorts` gets `approveReview`. `boardSeedPorts` answers the stored request through `RequestsToken` and `UserAnswersToken`; `board-seed.test.ts` uses `approveReview` of the shapings test support. `wire.test.ts`, `effects.test.ts`, `issue-links.test.ts` and `shaping-sessions.test.ts` approve through `answerReview`; "a failed approval leaves no change in the changes service" also asserts that the request is still open. Extend "Any resolution order": in each container, after the first resolve, run `approvable` and `answerReview(…, "approve")` → ok.
- [ ] **Step 5:** Run `bun test packages/shapings packages/mcp tests/repo tests/web` and `task lint` → PASS. `grep -rn "statelessShapingReviews\|livespec#195" apps packages tests` → no hit. Commit `feat(web): store the Shaping review as a request the user answers (#195)`.

---

## Task 6: Docs and the full check — implements 6

**Covers:** 6.1, 6.2
**Difficulty:** Normal
**Blocked by:** Task 5

**Files:**
- Modify: `docs/design/workbench/30-platform.md`
- Modify (only when stale): `.e2e/cache/**`

- [ ] **Step 1:** In §7, name `ReviewedShapings` beside `StuckRequests` and `UnitRequests` in the R3 row. In the table, the row "Shaping approval, review request (`shapings`)" becomes "Shaping review: the brief with its request, the answer with the approval or next round, the decline with the withdrawal (`shapings`, `requests`) | R3, R9 | follows". The #238 rows stay.
- [ ] **Step 2:** Run `task check` → PASS.
- [ ] **Step 3:** Run `task e2e:playwright`, then `task e2e:journeys:replay` → PASS. When a journey fails with `REPLAY_STALE` because of the new waiting count, check that the new screen is right, run `task e2e:journeys:record -- --workers 1`, commit the changed `.e2e/cache/` entries and replay again. Any other failure is a defect to fix, not to record.
- [ ] **Step 4:** Commit `docs(design): record how a Shaping and its review commit together (#195)`.

---

## Scenario → test

Tests carry the scenario's name. `(existing)` marks a test that exists today and keeps passing, adapted only where a task says so; some of these have an older name, given in quotes.

**shaping**
- Shaping is indexed; Progress and the brief keep the version; A new source raises the version; Declined Shaping is indexed closed → `packages/shapings/tests/server/item-source.test.ts`
- Briefing holds the brief and the findings; No-change brief; Title with a line break → `packages/shapings/tests/domain/review-content.test.ts`
- Entries resolve → `tests/repo/shapings-entries.test.ts`
- Unknown Shaping; Blank decline reason; Blank change-request note → `packages/shapings/tests/server/commands.test.ts` (existing)
- Change creator fake is idempotent per key; In-unit writes roll back with the Shaping (existing); Withdrawing twice changes nothing → `packages/shapings/tests/fakes/ports.test.ts`
- Brief opens the review; Unavailable review stores nothing; Request changes starts a new round; Findings are refused during review → `packages/shapings/tests/server/commands.test.ts` (existing)
- An agent cannot approve → `packages/shapings/tests/server/commands.test.ts`, `tests/repo/shapings-guard.test.ts`, `tests/repo/shapings-entries.test.ts`
- Another request does not decide the Shaping; Late review answer after decline → `packages/shapings/tests/review/decisions.test.ts`
- Approval creates every proposed change with its dependencies; Final names come from the changes service; Amending a started change is refused; Unknown existing dependency is refused; Amendment of a not-started change; Context package carries the brief; A refused creation leaves nothing; Decline after a refused approval creates nothing; Request changes after a refused approval → `packages/shapings/tests/server/approve.test.ts` (existing)
- Decline ends the Shaping; Decline during review; Failed withdrawal keeps the Shaping in review → `packages/shapings/tests/server/commands.test.ts`
- Approval with an activation bumps once → `packages/shapings/tests/server/approve.test.ts` (existing); Refusals keep the version → `packages/shapings/tests/server/commands.test.ts`
- Every command writes in one transaction → `packages/shapings/tests/server/commands.test.ts`, `packages/shapings/tests/review/decisions.test.ts`; Restart keeps the Shaping; Rollback publishes nothing → `packages/shapings/tests/server/commands.test.ts` (existing); Existing approvals are backfilled → `packages/shapings/tests/store/migrations.test.ts` (existing)
- Refused command is traced; Progress command is traced → `packages/shapings/tests/server/commands.test.ts`

**requests**
- Approval decides both; Refused approval keeps the request open; Refused creation keeps both codes; Source added before the answer is stale; Failed request write undoes the Shaping; Concurrent review answers → `packages/requests/tests/user/review-answers.test.ts`
- Withdrawal commits with the caller; Closed or unknown request; Shaping review opens inside a unit; Gate kinds are rejected → `packages/requests/tests/server/in-unit.test.ts`
- Shaping review cites only its Shaping → `packages/requests/tests/validate/validate-request.test.ts`
- Request changes closes a Shaping review → `packages/requests/tests/domain/rounds.test.ts`, `packages/requests/tests/user/review-answers.test.ts`
- Shaping review notes reach the current session → `packages/requests/tests/server/input-effect.test.ts`
- Shaping review answer carries gate → `packages/requests/tests/user/review-answers.test.ts`
- A request without evidence is refused ("question without evidence lists evidence"); Every missing field is listed; Two recommended options are refused; Gate citing only its change is refused ("define gate citing only a change lists evidence"); Gate options come from the application ("ship gate without options gets the single approve option") → `packages/requests/tests/validate/validate-request.test.ts` (existing)
- Option requiring notes → `packages/requests/tests/server/commands.test.ts` (existing)
- Answer moves the request ("moves the request, queues one answer input and clears the draft"); A closed request cannot be answered again ("answering again is request-closed"); Refused answer keeps the draft → `packages/requests/tests/user/answers.test.ts` (existing)
- Recommended option is never preselected ("the recommended option is not applied without optionId"); Own answer only for questions ("own answer on a question with text", "own on a stuck request is an unknown option"); Option requiring notes needs notes ("without notes is invalid-answer; blank notes too", "with notes answers and keeps them"); Gate answer carries gate → `packages/requests/tests/domain/answer.test.ts` (existing)
- Request changes goes back to the asker ("closes the round, queues an input, clears the draft; approve then awaits…"); Request changes needs notes ("empty notes is invalid-answer and keeps the draft") → `packages/requests/tests/user/answers.test.ts` (existing)
- Revision opens the next round ("after changes requested starts round 2"); Request changes on a gate carries gate; Each round of a gate is its own milestone → `packages/requests/tests/domain/rounds.test.ts` (existing)
- Application-raised request reaches the main session; Failed enqueue keeps the answer; Input is committed with the command; Refused command stores no effect → `packages/requests/tests/user/answers.test.ts` (existing)
- Repeated effect adds no second Input; Missing session ends the effect; Removed request ends the effect; Failure text stays out of the outbox → `packages/requests/tests/server/input-effect.test.ts` (existing)

**references-search**
- Shaping kind; Prefix and name identify the same kind; Unknown kind is refused → `packages/references/tests/domain/kinds.test.ts`

**usage-metrics**
- Closed review and withdrawal end the waiting → `packages/usage/tests/store/facts-projector.test.ts`
- Fact commits with its event; Same event once; Answer closes the request fact → `packages/usage/tests/store/facts-projector.test.ts` (existing)
- Time per phase; Open phase runs to now; Open request ages → `packages/usage/tests/domain/metrics/time.test.ts` (existing)

**ui-chat, ui-shell-dialogs**
- Wording only; every scenario is copied unchanged and keeps its existing journey or test.

**composition-root**
- Any resolution order → `tests/web/composition/reviewed-shapings-adapter.test.ts`
- Submitted brief can be read as a request; Approving the review creates the changes; Refused approval leaves both open; Request changes starts the next round; Source added during the review; Progress does not make the review stale; Declining withdraws the review; A failure on either side leaves both unchanged; Failed session still gets the notes → `tests/web/composition/shaping-reviews.test.ts`
- Default project forge carries the Shaping effects; Approved Shaping reaches the forge through the outbox; Failed forge effects are retried at the next start → `tests/web/composition/wire.test.ts` (approving through the request)
- Every other scenario of "Composition root" → `tests/web/composition/` (existing)
