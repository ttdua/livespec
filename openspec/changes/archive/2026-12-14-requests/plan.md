# Requests Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` (`requests`, `domain-contracts`, `composition-root`) and `design.md`.

**Goal:** Add `@livespec/requests`, the Request aggregate behind every review dialog (required context, evidence, briefing support, rounds, discussion, staleness, user-only answers, gate findings rule, withdrawal, UI reads), three catalog events, and its composition binding as the real `GateStatus`, `StuckRequests` and `open-request` adapters of `@livespec/changes`.

**Architecture:** Same shape as `packages/changes`: pure `domain/` (types, validation, decide functions), `store/` (Kysely repository + `requests` migrations), `server/` service that loads, decides and saves in one `transact` unit and publishes after commit, `user/` entry for the only commands that answer, `fakes/` and `testing/`. Everything owned by another module is a port in `server/ports.ts`; the web composition root adapts changes, references, inputs and dialog drafts in a new `requests-adapters.ts`.

**Tech Stack:** Bun, TypeScript, Kysely on `bun:sqlite` via `@livespec/store`, valibot `1.6.0`, `bun test`.

## Global Constraints

- Bun only; exact versions; English code/docs/commits; TDD (failing test first); follow `coding-standards` and `ddd-standards`.
- `domain/` is pure: imports only `@livespec/contracts`, `@livespec/references` root entry (values/types only) and relative paths; no `Date.now()`, `new Date()`, `Math.random()`, `crypto.randomUUID()`, `Bun.`, `process.`.
- Runtime dependencies: exactly `@livespec/contracts`, `@livespec/references`, `@livespec/store` (`workspace:*`), `kysely` `0.29.9`, `valibot` `1.6.0`; never `@livespec/di`, never `@livespec/changes`.
- Migration `202612210000_requests_create_tables`, module `requests` (later than `202612200000_sessions_create_tables`).
- Logs carry ids and codes only; never ask, why now, notes, comments, message text.
- Gate per task: `bun run typecheck && bun run lint && bun test <paths of the task>`; final: `bun run check`.

## Review Focus

- No path answers a request except `@livespec/requests/user` → Task 2 guard tests; Task 5 asserts the root service has no `answer`/`requestChanges`/`discuss` keys.
- Refusal order of `answer` is fixed (`invalid-answer`, `request-closed`, `awaiting-revision`, `unknown-option`, `stale`, `open-findings`) → Task 3 table test.
- Content version skips `change`/`session` references; gates must cite another kind → Task 2 tests.
- Draft cleared only after a committed answer or Request changes → Task 6 tests "refused answer keeps the draft".
- Lost optimistic write is re-decided once (loser gets `request-closed`) → Task 6 concurrency test.
- No DI cycle: the requests side reads changes through the repository, never the changes service (design D13) → Task 7 tests run `nextPhase` and an over-cap `returnToPhase` with the services resolved in both orders.
- Ports are called outside the unit of work (single store connection) → Task 5 test with an SQLite store and a resolver that queries the same store.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `EventPayloads` (contracts) | modified | adds `"request.revised": { requestId: RequestId; round: number; revision: number }`, `"request.changes-requested": { requestId: RequestId; round: number }`, `"request.withdrawn": { requestId: RequestId }`; `EVENT_TYPE_KEYS` gains the 3 keys after `request.answered` | yes |
| `RequestSubject` | new | `{ kind: "change"; changeId: ChangeId; unitId?: UnitId } \| { kind: "shaping"; shapingId: ShapingId }` | yes |
| `RequestOrigin` | new | `{ phaseId?: string; phaseKind?: PhaseKind; iteration?: number; unitId?: UnitId; attempt?: number; sessionId?: SessionId }` (phase fields required for change subjects) | yes |
| `RequestOption` | new | `{ id: string; label: string; consequence: string; recommended: boolean }` | yes |
| `BriefingClaim` | new | `{ text: string; evidence: readonly Reference[] }` | yes |
| `RequestContent` | new | `{ ask: string; whyNow: string; evidence: readonly Reference[]; options: readonly RequestOption[]; ifNotAnswered: { blocking: boolean; onLater: string }; briefing: readonly BriefingClaim[]; allowOwnAnswer: boolean }` | yes |
| `NewRequest` | new | input of `open` (validated from `unknown`): `{ projectId; kind: RequestKind; subject: RequestSubject; origin?: RequestOrigin; asker?: SessionId; content: Omit<RequestContent, "options" \| "briefing" \| "allowOwnAnswer"> & { options?; briefing?; allowOwnAnswer? }; key?: string }` | yes |
| `AnswerRecord` | new | `{ optionId: string; ownAnswer?: string; notes: string; comments: readonly InlineComment[]; at: Date; actor: "user" }`; `InlineComment = { target: string; text: string }` | yes |
| `RequestState` | new | `{ stage: "open"; awaitingRevision: boolean } \| { stage: "answered"; answer: AnswerRecord } \| { stage: "withdrawn"; reason: string; at: Date }` | yes |
| `RequestRound` | new | `{ round: number; content: RequestContent; outcome: "open" \| "changes-requested" \| "answered" \| "withdrawn"; notes?: string; comments?: readonly InlineComment[]; at?: Date }` | yes |
| `ThreadMessage` | new | `{ seq: number; author: "user" \| "agent"; text: string; at: Date }` | yes |
| `Request` | new | `{ id: RequestId; projectId: ProjectId; kind: RequestKind; subject; origin; asker?: SessionId; content: RequestContent; state: RequestState; round: number; revision: number; version: number; openedAt: Date }` | yes |
| `RequestErrorCode` | new | `"incomplete-request" \| "invalid-subject" \| "unresolved-evidence" \| "open-findings" \| "gate-already-open" \| "request-not-found" \| "request-closed" \| "awaiting-revision" \| "unknown-option" \| "invalid-answer" \| "stale" \| "not-the-asker" \| "no-asker"`; `incomplete-request` → `details.missing: string[]`; `unresolved-evidence` → `details.references: string[]` (text form); `open-findings` → `details.findings: ReviewFinding[]`; `gate-already-open` → `details.requestId` | yes |
| `ReviewFinding` / `FindingsReport` | new | `{ id: string; title: string; severity: string; disposition?: string; open: boolean }` / `{ ran: boolean; findings: readonly ReviewFinding[] }` | yes |
| `EvidenceResolution` | new | `{ reference: Reference; status: "current" \| "changed" \| "missing"; currentVersion?: number }` | yes |
| `RequestView` | new | `Request & { contentVersion: string; rounds: readonly RequestRound[]; thread: readonly ThreadMessage[]; evidence: readonly EvidenceResolution[]; claims: readonly (BriefingClaim & { support: "supported" \| "unsupported" })[]; findings?: readonly ReviewFinding[] }` | yes |
| `RequestRow` | new | `{ id; kind; subject; ask: string; whyNow: string; blocking: boolean; state: RequestState["stage"]; awaitingRevision: boolean; round: number; openedAt: Date }` | yes |
| `ItemRef` | new | `{ kind: "change"; changeId } \| { kind: "unit"; changeId; unitId } \| { kind: "shaping"; shapingId }` (argument of `listByItem`) | yes |
| `EvidenceResolver` (port) | new | `{ resolveMany(projectId, refs: readonly Reference[]): Promise<readonly EvidenceResolution[]> }` (input order) | yes |
| `ReviewFindings` (port) | new | `{ ofPhase(q: { changeId; phaseId: string; iteration: number; review: "spec" \| "plan" }): Promise<FindingsReport> }` | yes |
| `RequestInputs` (port) | new | `{ enqueue(req: { projectId; sessionId: SessionId; class: "answer" \| "instruction"; key: string; text: string }): Async<void, "invalid-input"> }` | yes |
| `MainSessionOf` (port) | new | `{ of(changeId): Promise<SessionId \| undefined> }` | yes |
| `AnswerDrafts` (port) | new | `{ clear(key: string): Promise<void> }` (key `request:<id>`) | yes |
| `RequestRepository` | new | factory `(db: Kysely<RequestsTables>) => RequestRepository`; `{ get(id); byKey(projectId, key); openGate(kind, changeId, phaseId, iteration): Promise<Request \| undefined>; gates(changeId, phaseId, iteration): Promise<readonly Request[]>; insert(r: Request, firstRound: RequestRound, key?): Promise<void>; save(r: Request, expectedVersion: number): Promise<boolean>; putRound(id, round: RequestRound): Promise<void>; rounds(id): Promise<readonly RequestRound[]>; appendMessage(id, m: Omit<ThreadMessage, "seq">): Promise<ThreadMessage>; thread(id): Promise<readonly ThreadMessage[]>; listWaiting(projectId): Promise<readonly Request[]>; listByItem(projectId, ref: ItemRef): Promise<readonly Request[]>; openByChange(changeId): Promise<readonly Request[]>; openBlocking(projectId): Promise<readonly Request[]> }` | no |
| `RequestsService` | new | commands `open(raw: unknown): Async<Request, RequestErrorCode>`; `revise(id, raw: unknown, by: { sessionId?: SessionId; application?: true }): Async<Request, RequestErrorCode>`; `reply(id, sessionId, text): Async<ThreadMessage, RequestErrorCode>`; `withdrawOpenOf(changeId, reason): Promise<number>`; reads `get(id): Async<RequestView, "request-not-found">`, `listWaiting(projectId): Promise<readonly RequestRow[]>`, `listByItem(projectId, ref: ItemRef): Promise<readonly RequestRow[]>`; queries `gateApproved(changeId, phaseId, iteration): Promise<boolean>`, `gateRequested(changeId, phaseId, iteration): Promise<boolean>`, `raiseIterationStuck(q: { projectId; changeId; changeVersion: number; origin: RequestOrigin; iterations: number; reason: string })` (apply deviation: `changeVersion` added so the Stuck evidence cites the current change version): Promise<RequestId>`, `stuckAnswer(changeId, id): Promise<"allowing" \| "not-allowing" \| "pending">`, `openBlockingByChange(projectId): Promise<ReadonlyMap<ChangeId, readonly { requestId: RequestId; ask: string }[]>>`; `RequestQueries = Pick<RequestsService, "gateApproved" \| "gateRequested" \| "raiseIterationStuck" \| "stuckAnswer" \| "openBlockingByChange">` is what the adapters take | yes |
| `UserAnswers` (`./user`) | new | `{ answer(id, input: { optionId?: string; ownAnswer?: string; notes?: string; comments?: InlineComment[]; contentVersion: string }): Async<Request, RequestErrorCode>; requestChanges(id, input: { notes: string; comments?: InlineComment[]; contentVersion: string }): Async<Request, RequestErrorCode>; discuss(id, text: string): Async<ThreadMessage, RequestErrorCode> }`; `createUserAnswers(deps: RequestsServiceDeps): UserAnswers` | yes |
| `RequestsServiceDeps` | new | `{ db: Kysely<OutboxTables & RequestsTables>; repos; evidence: EvidenceResolver; findings: ReviewFindings; inputs: RequestInputs; mainSessions: MainSessionOf; drafts: AnswerDrafts; clock; ids; bus; logger; tracer }` | no |
| `AnswerContext` (domain) | new | `{ contentVersion: string; findings: FindingsReport \| undefined }`; `findings` is a required key, a Define/Plan gate approve with `undefined` throws (apply deviation: the optional key let a caller skip the findings rule) | no |
| `validateNewRequest` location | new | valibot parsing in `src/validate/validate-request.ts`, pure checks `checkNewRequest` in `src/domain/validate-request.ts` (apply deviation: spec forbids valibot in `domain/`); option id `own` is reserved and refused by validation | no |
| `attachRequestLifecycle` | new | `(bus: EventBus, service: Pick<RequestsService, "withdrawOpenOf">) => () => void` | yes |
| `requestItemSource` | new | `ItemSource<RequestsTables>` named `requests`, event types the five `request.*` | yes |
| `requestsMigrations` / `RequestsTables` | new | module `requests`: `request(id pk, project_id, kind, subject_kind, change_id null, unit_id null, shaping_id null, origin json, phase_id null, iteration null, asker null, content json, state json, is_open int, awaiting_revision int, blocking int, round int, revision int, version int, opened_at int, idempotency_key null; unique(project_id, idempotency_key); index(project_id, is_open); index(change_id, kind, phase_id, iteration); index(shaping_id))`, `request_round(request_id, round, content json, outcome, notes null, comments json null, at null; pk(request_id, round))` (as design D11), `request_message(request_id, seq, author, text, at; pk(request_id, seq))` | no |
| `RequestsToken` (web) | new | `token<RequestsService>("Requests")`; `UserAnswersToken = token<UserAnswers>("UserAnswers")`; `RequestLifecycleToken = token<{ stop(): void }>("RequestLifecycle")` (singleton, dispose = stop); `startRequests(r: Resolver): void` resolves it | no |
| `AppAdapters` (web) | modified | adds optional `reviewFindings?: ReviewFindings` | no |
| `AppDatabase` (web) | modified | `& RequestsTables` | no |
| `noGateStatus`, `inMemoryStuckRequests` (web) | modified | removed from `changes-adapters.ts` | no |

---

## Task 1: Request events in the catalog — implements 1

**Covers:** 1.1, 1.2
**Difficulty:** Easy
**Blocked by:** none

**Files:** Modify `packages/contracts/src/events/catalog.ts`, `packages/contracts/src/events/catalog.test.ts`, `packages/usage/src/store/facts-projector.ts` (no `default`; lint-only exhaustiveness); any other module whose exhaustive switch fails typecheck or lint.

- [ ] **Step 1:** In `catalog.test.ts` expect 41 types with the three after `request.answered`; add test "Request round events" sampling each payload (Contracts: `EventPayloads`).
- [ ] **Step 2:** `bun test packages/contracts` → FAIL.
- [ ] **Step 3:** Add payloads and keys; add the three types to the no-op cases of `facts-projector.ts`.
- [ ] **Step 4:** `bun run typecheck && bun run lint && bun test packages/contracts packages/usage` → PASS (fix reported switches).
- [ ] **Step 5:** Commit `feat(contracts): add request round events to the catalog`.

## Task 2: Package scaffold, domain model and required context — implements 2

**Covers:** 2.1, 2.2, 2.3, 2.4, 2.5
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:** Modify root `package.json` (devDependency `@livespec/requests` `workspace:*`); create `packages/requests/package.json`, `src/index.ts`, `src/user/index.ts` (empty export placeholder replaced in Task 6), `src/fakes/index.ts`, `src/testing/index.ts`, `src/domain/request.ts`, `src/domain/validate-request.ts`, `src/domain/content-version.ts`, `src/domain/claims.ts` and `*.test.ts`; `tests/repo/requests-entries.test.ts`, `tests/repo/requests-guard.test.ts`.

**Interfaces — Produces:** Contracts types `Request`…`RequestErrorCode`; `validateNewRequest(raw: unknown): Result<NewRequestValid, DomainError<"incomplete-request" | "invalid-subject">>` (gate options set to `[{ id: "approve", label: "Approve", consequence: "<phase> gate passes", recommended: false }]`); `contentVersion(revision, resolutions): string`; `claimSupport(claims, resolutions)`.

- [ ] **Step 1:** Copy `packages/sample`; name `@livespec/requests`; exports `.`, `./user`, `./fakes`, `./testing`; the five dependencies; add it to the root devDependencies; `bun install`.
- [ ] **Step 2:** `requests-entries.test.ts` (style of `changes-entries.test.ts`: four entries import; dependency keys equal the five). `requests-guard.test.ts`: domain purity (copy of `changes-guard.test.ts`, allowing `@livespec/references` root only) and `findUserEntryImports(files)`: flags `@livespec/requests/user` in `from`, `import()`, `export … from`, and any path containing `requests/src/user` in files outside `packages/requests/` and outside `apps/web/src/lib/features/*/remote/`, `apps/web/src/lib/features/*/server/`, `apps/web/src/lib/server/composition/`; unit cases for `packages/mcp/src/x.ts` (package specifier) and `packages/session-pool/src/x.ts` (relative path) reported; the scan covers `packages/*/src/**/*.ts` and `apps/web/src/**/*.{ts,svelte}` (not `tests/`, whose fixtures name the entry) and returns `[]`.
- [ ] **Step 3:** `validate-request.test.ts`: question without evidence → `incomplete-request` with `evidence`; empty ask + option without consequence + no ifNotAnswered → all three listed; two recommended → refused; plan gate with `phaseKind: "build"` → `invalid-subject`; change subject without origin phase → `invalid-subject`; shaping review with change subject → `invalid-subject`; define gate citing only `change` → `incomplete-request` `evidence`; ship gate without options → single `approve`; `allowOwnAnswer` on stuck → `incomplete-request` `allowOwnAnswer`; unit question keeps subject and origin.
- [ ] **Step 4:** `content-version.test.ts`: changing a requirement version changes the string; changing a `change`/`session` version does not; revision changes it. `claims.test.ts`: claim with resolvable document → `supported`; none → `unsupported`; one missing ref → `unsupported`.
- [ ] **Step 5:** `bun test packages/requests tests/repo/requests-*` → FAIL.
- [ ] **Step 6:** Implement; valibot schema at the boundary, then domain checks accumulating every missing path.
- [ ] **Step 7:** `bun run typecheck && bun test packages/requests tests/repo/requests-*` → PASS.
- [ ] **Step 8:** Commit `feat(requests): scaffold package with request model and required context`.

## Task 3: Domain decisions — implements 3

**Covers:** 3.1, 3.2, 3.3, 3.4
**Difficulty:** Hard
**Blocked by:** Task 2

**Files:** Create `packages/requests/src/domain/decision.ts` (Facts, Outcome, refuse, makeEvent like `packages/changes/src/domain/decision.ts`), `domain/open.ts`, `domain/answer.ts`, `domain/rounds.ts` (revise, request changes, withdraw), `domain/thread.ts`, `domain/findings.ts` and `*.test.ts`.

**Interfaces — Produces:** `Outcome = { request: Request; rounds: readonly RequestRound[]; message?: Omit<ThreadMessage, "seq">; events: readonly DomainEvent[]; inputs: readonly PlannedInput[]; clearDraft: boolean }`, `PlannedInput = { class: "answer" | "instruction"; key: string; text: string }` (session chosen by the service; for a message the service appends it first and builds the key with its seq); `decideOpen(valid, id, f)`, `decideRevise(r, valid, by, f)`, `decideAnswer(r, input, ctx: { contentVersion: string; findings?: FindingsReport }, f)`, `decideRequestChanges(r, input, ctx, f)`, `decideDiscuss(r, text, f)`, `decideReply(r, sessionId, text, f)`, `decideWithdraw(r, reason, f)`, `gateFindingsRefusal(kind, report): DomainError<"open-findings"> | undefined`.

- [ ] **Step 1:** `answer.test.ts`: refusal-order table (each row sets exactly the conditions so the earlier code wins: no option + closed → `invalid-answer`; closed + awaiting → `request-closed`; awaiting + unknown option → `awaiting-revision`; unknown + stale → `unknown-option`; stale + open finding → `stale`); success sets `answered`, actor `user`, round outcome `answered`, `request.answered`, one `answer` input key `request:<id>:answer`, `clearDraft: true`; recommended option not applied without `optionId`; `own` on question with text OK, empty text `invalid-answer`, `own` on stuck `unknown-option`.
- [ ] **Step 2:** `rounds.test.ts`: request changes closes round 1 (`changes-requested`, notes), `awaitingRevision`, event, input key `request:<id>:round:1`, `clearDraft`; empty notes `invalid-answer`; on a closed request `request-closed`; twice `awaiting-revision`; without asker `no-asker`; revise after → round 2, revision 2, `request.revised`; revise of open round → same round, revision +1; revise by other session `not-the-asker`; revise closed `request-closed`; withdraw open (also awaiting) → `withdrawn`, event; withdraw closed → no-op.
- [ ] **Step 3:** `open.test.ts` (round 1, revision 1, version 1, `request.opened` with change or shaping id) and `thread.test.ts` (discuss: `instruction` input key `request:<id>:msg:<seq>`, state unchanged; reply from other session `not-the-asker`; closed `request-closed`). `findings.test.ts`: define with one open + one closed → lists only open; `ran: false` → none; plan with open → refused.
- [ ] **Step 4:** `bun test packages/requests/src/domain` → FAIL.
- [ ] **Step 5:** Implement immutably; every decide validates state first.
- [ ] **Step 6:** `bun run typecheck && bun test packages/requests` → PASS.
- [ ] **Step 7:** Commit `feat(requests): add open, answer, round and withdraw decisions`.

## Task 4: Ports, fakes and repositories — implements 4

**Covers:** 4.1, 4.2, 4.3, 4.4
**Difficulty:** Normal
**Blocked by:** Task 3

**Files:** Create `packages/requests/src/server/ports.ts`, `src/fakes/repository.ts`, `src/fakes/ports.ts`, `src/fakes/index.ts`, `src/testing/repository-contract.ts`, `src/testing/index.ts`, `src/store/schema.ts`, `src/store/rows.ts`, `src/store/migrations.ts`, `src/store/request-repository.ts`, `src/store/index.ts`, `src/store/repositories.test.ts`, `src/fakes/ports.test.ts`.

- [ ] **Step 1:** Write `describeRequestRepositoryContract(label, setup)`: insert/get round-trip; duplicate key rejects; `byKey`; `save` with stale version returns false; `putRound`/`rounds` ordered; `appendMessage` numbers seq 1..n; `listWaiting` excludes closed and awaiting, oldest first; `listByItem` change includes unit requests and withdrawn, unit only its own; `openGate`/`gates` by origin; `openByChange`; `openBlocking` excludes non-blocking and awaiting.
- [ ] **Step 2:** Run the suite against the in-memory repo and against SQLite (`openTestStore` + `requestsMigrations`) in `repositories.test.ts` → FAIL.
- [ ] **Step 3:** Implement ports (Contracts), fakes (`FakeEvidenceResolver` with `set(ref, status, version)` and a call log, `FakeReviewFindings`, `RecordingRequestInputs`, `FakeMainSessionOf`, `RecordingAnswerDrafts`), in-memory repo, migrations and Kysely repo; `listWaiting`/`listByItem` are one select each.
- [ ] **Step 4:** `bun run typecheck && bun test packages/requests` → PASS.
- [ ] **Step 5:** Commit `feat(requests): add repositories, migrations and port fakes`.

## Task 5: Requests service — implements 5

**Covers:** 5.1, 5.2, 5.3, 5.4, 5.5
**Difficulty:** Hard
**Blocked by:** Task 4

**Files:** Create `packages/requests/src/server/deps.ts`, `server/run-command.ts` (read and gather port facts outside the unit → decide and save inside `transact`, one re-decide on lost version → publish after commit → effects after commit; copy the shape of `packages/changes/src/server/run-command.ts`), `server/effects.ts` (inputs to asker or main session, drafts, id-only logging), `server/commands.ts`, `server/reads.ts`, `server/queries.ts`, `server/lifecycle.ts`, `server/item-source.ts`, `server/requests-service.ts` and `*.test.ts`; modify `src/index.ts`.

- [ ] **Step 1:** `commands.test.ts`: open publishes `request.opened`; same key → same id, one event; unit question stored with subject and origin; ship gate stored with the single `approve` option; `unresolved-evidence` lists only the missing unit, nothing stored; define with open finding refused, nothing stored; plan with open finding refused; plan without review opens; `gate-already-open` with id, and a new one opens after the first is answered and after one is withdrawn; idempotency key wins over `gate-already-open`; revise publishes `request.revised`; revise with an unresolvable reference → `unresolved-evidence`, nothing changed; reply stored in thread; service object has no `answer`, `requestChanges`, `discuss`; on an SQLite test store, an evidence resolver that queries the same store does not deadlock (ports outside the unit; test timeout 2000 ms so a regression fails instead of hanging).
- [ ] **Step 2:** `reads.test.ts`: `get` calls the resolver once with the 4 distinct refs (3 evidence + 2 claims sharing a document); claims support; gate `get` lists findings with dispositions and calls findings once; `listWaiting` three open oldest first (repo call count 1); `listByItem` change/unit.
- [ ] **Step 3:** `queries.test.ts`: define approved at iteration 1 → `gateApproved(c1, define, 1)` true, iteration 2 false; with an answered and a later open gate of the same iteration, still true (scans every gate of the iteration); `gateRequested` true for open and withdrawn plan gates; `raiseIterationStuck` twice same id, answer `continue` → `allowing`, `stop` → `not-allowing`, withdrawn → `not-allowing`, open → `pending`, other change → `not-allowing`; `openBlockingByChange` only blocking, not awaiting.
- [ ] **Step 4:** `lifecycle.test.ts`: `change.abandoned` withdraws open question and awaiting gate, leaves answered gate, one `request.withdrawn` each; `change.merged` withdraws. `item-source.test.ts`: opened then answered → upsert with latest version, title = ask, open false (style of `packages/references` projector tests with `fakeItemSource` replaced by `requestItemSource`).
- [ ] **Step 5:** `bun test packages/requests/src/server` → FAIL.
- [ ] **Step 6:** Implement; spans `requests.<name>` via `traced`; refusals set `error.code`.
- [ ] **Step 7:** `bun run typecheck && bun test packages/requests` → PASS.
- [ ] **Step 8:** Commit `feat(requests): add requests service, reads, change queries and item source`.

## Task 6: User answers entry — implements 6

**Covers:** 6.1, 6.2
**Difficulty:** Normal
**Blocked by:** Task 5

**Files:** Create `packages/requests/src/user/answers.ts`, `src/user/answers.test.ts`; modify `src/user/index.ts`.

- [ ] **Step 1:** `answers.test.ts`: answer moves the request (actor `user`, event, one `answer` input to asker, draft `request:<id>` cleared); answered again → `request-closed`; stale after evidence version change → `stale`, draft kept; revision makes earlier version stale; change-version bump not stale; finding opened after gate → `open-findings`; request changes → round closed, input, draft cleared, approve → `awaiting-revision`; empty notes → `invalid-answer`; discuss → thread + `instruction` input, state unchanged; application-raised Stuck answer → input to `FakeMainSessionOf` session; no session → no input, warning with ids only, answer committed; two concurrent answers (`Promise.all`) → one ok, one `request-closed`, one `request.answered`.
- [ ] **Step 2:** `bun test packages/requests/src/user` → FAIL.
- [ ] **Step 3:** Implement `createUserAnswers` over the Task 5 `run-command`; effects after commit.
- [ ] **Step 4:** `bun run typecheck && bun test packages/requests tests/repo/requests-*` → PASS.
- [ ] **Step 5:** Commit `feat(requests): add user answers entry`.

## Task 7: Composition — implements 7

**Covers:** 7.1, 7.2, 7.3, 7.4, 7.5
**Difficulty:** Hard
**Blocked by:** Task 6

**Files:** Modify `apps/web/package.json` (add `@livespec/requests` `workspace:*`), `apps/web/src/lib/server/composition/compose.ts` (migrations, `startRequests`), `tokens.ts`, `wire.ts`, `changes-adapters.ts`; create `apps/web/src/lib/server/composition/requests-adapters.ts`, `apps/web/src/lib/server/composition/wire-requests.ts` (bindings, `startRequests`); create `tests/web/composition/requests.test.ts`; modify `tests/web/composition/compose.test.ts` and add `requestsMigrations` to the store module lists in `tests/web/composition/wire.test.ts`, `tests/web/support/sessions.ts` (and call `startRequests`), `tests/web/mcp-route.test.ts` (stores that reach changes only).

- [ ] **Step 1:** Tests: older data dir without `requests` migrations builds and `request` exists; container resolves `RequestsToken`, `UserAnswersToken`; the test wiring calls `startRequests(app)` like `wireSessions`; Define gate (origin `{ phaseId: "define", phaseKind: "specify", iteration: 1 }` read from the change) citing the change and a requirement indexed by `fakeItemSource` (passed as `referenceSources`, mapping `change.created` to an upsert of `requirement/<id>` version 1), approved through `UserAnswers`, lets `nextPhase` move a change with a delta to `plan`, run once resolving `ChangesToken` first and once resolving `RequestsToken` first (no `CycleError`); open blocking question → change status `waiting-for-you` with `open-request`; answer → Input queue has one `answer` for `s-1`, draft gone; abandon → question withdrawn; over-cap return → request id listed by `listWaiting`.
- [ ] **Step 2:** Run them → FAIL.
- [ ] **Step 3:** `requests-adapters.ts`: `evidenceResolverOf(changeRepo, search)` (change refs → one `changeRepo.byIds`, version = change version; other kinds → one `search.resolveMany`; merged back in input order); `noReviewFindings` (`ran: false`); `requestInputsOf(queue)`; `mainSessionOf(changeRepo)`; `answerDraftsOf(drafts)`; `gateStatusOf(queries: RequestQueries)`, `stuckRequestsOf(queries, changeRepo)` (reads project id and current phase origin from the repo), `openRequestSignalsOf(queries)` (`{ code: "open-request", detail: ask }`). `changeRepo = sqliteChangeRepositories(r.resolve(StoreToken))`; the requests factory never resolves `ChangesToken`.
- [ ] **Step 4:** Wire in `wire-requests.ts` called from `wire.ts`: migrations, `AppDatabase`, tokens, `requestItemSource` first in the references projector, `RequestLifecycleToken` (subscribes with `attachRequestLifecycle`, dispose unsubscribes) resolved by `startRequests` from `composeApp` next to `startSessions`; changes deps `gates: a.gateStatus ?? gateStatusOf(...)`, `stuck: a.stuckRequests ?? stuckRequestsOf(...)`, `signals: [openRequestSignalsOf(...), ...(a.statusSignals ?? [])]`; delete `noGateStatus` and `inMemoryStuckRequests`.
- [ ] **Step 5:** `bun run typecheck && bun test tests/web/composition` → PASS.
- [ ] **Step 6:** `bun run check` → PASS.
- [ ] **Step 7:** Commit `feat(web): bind the requests service and its change adapters`.

---

## Scenario → test

### requests
- Entries resolve → `tests/repo/requests-entries.test.ts`
- Domain stays pure → `tests/repo/requests-guard.test.ts` "domain stays pure"
- Plan gate outside a plan phase is refused → `validate/validate-request.test.ts`
- Change subject without origin is refused → `validate/validate-request.test.ts`
- Question about a unit → `validate/validate-request.test.ts` + `server/commands.test.ts` (stored)
- A request without evidence is refused → `validate/validate-request.test.ts` + `server/commands.test.ts` (nothing stored, no event)
- Every missing field is listed → `validate/validate-request.test.ts`
- Two recommended options are refused → `validate/validate-request.test.ts`
- Gate citing only its change is refused → `validate/validate-request.test.ts`
- Gate options come from the application → `validate/validate-request.test.ts` + `server/commands.test.ts` (stored)
- Unresolvable reference is refused by name → `server/commands.test.ts`
- Claim without evidence is flagged → `domain/claims.test.ts` + `server/reads.test.ts`
- One gate per phase iteration → `server/commands.test.ts`
- Open publishes the event → `server/commands.test.ts`
- Same key returns the same request → `server/commands.test.ts`
- Define gate with an open finding is refused → `server/commands.test.ts`
- Plan gate with an open finding is refused → `domain/findings.test.ts` + `server/commands.test.ts`
- Plan gate without a plan review opens → `server/commands.test.ts`
- Finding opened after the gate blocks approval → `user/answers.test.ts`
- Gate shows findings with dispositions → `server/reads.test.ts`
- An answer against a stale version is refused → `user/answers.test.ts`
- Gate goes stale when its spec changes → `user/answers.test.ts`
- Change steps do not make a request stale → `domain/content-version.test.ts` + `user/answers.test.ts`
- A revision makes earlier reads stale → `user/answers.test.ts`
- No code path lets an agent answer → `tests/repo/requests-guard.test.ts` repo scan + `server/commands.test.ts` (no answer keys)
- Agent tool import is reported → `tests/repo/requests-guard.test.ts`
- Answer moves the request → `user/answers.test.ts`
- Recommended option is never preselected → `domain/answer.test.ts`
- A closed request cannot be answered again → `user/answers.test.ts`
- Refused answer keeps the draft → `user/answers.test.ts`
- Own answer only for questions → `domain/answer.test.ts`
- Request changes goes back to the asker → `user/answers.test.ts`
- Revision opens the next round → `domain/rounds.test.ts` + `server/commands.test.ts`
- Request changes needs notes → `user/answers.test.ts`
- Revision of an open round → `domain/rounds.test.ts`
- Discuss keeps the request open → `user/answers.test.ts`
- Application-raised request reaches the main session → `user/answers.test.ts`
- Abandoned change withdraws its requests → `server/lifecycle.test.ts`
- A request awaiting revision is withdrawn too → `server/lifecycle.test.ts`
- Merged change withdraws its requests → `server/lifecycle.test.ts`
- Waiting list in one query → `server/reads.test.ts`
- Requests of a change → `server/reads.test.ts` + repository contract
- One read for the dialog → `server/reads.test.ts`
- Approval counts only for its iteration → `server/queries.test.ts`
- Stuck raised once → `server/queries.test.ts`
- Open blocking request is a status reason → `server/queries.test.ts`
- Answered request is indexed closed → `server/item-source.test.ts`
- Concurrent answers → `user/answers.test.ts`
- Repositories pass the contract → `store/repositories.test.ts`

### domain-contracts
- Catalog is closed and complete, Request round events (and the unchanged scenarios) → `packages/contracts/src/events/catalog.test.ts`

### composition-root
- Data directory from before the requests migrations → `tests/web/composition/compose.test.ts`
- Container from AppConfig (requests migrations and token) → `tests/web/composition/compose.test.ts`
- Approved Define gate lets a change leave define → `tests/web/composition/requests.test.ts`
- Open request shows waiting for you → `tests/web/composition/requests.test.ts`
- Answer reaches the asker and clears the draft → `tests/web/composition/requests.test.ts`
- Abandoning a change withdraws its requests → `tests/web/composition/requests.test.ts`
- Iteration cap raises a stored Stuck request → `tests/web/composition/requests.test.ts`
- Every other unchanged scenario → existing tests in `tests/web/composition/`
