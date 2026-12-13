## 1. Request events in the catalog

Blocked by: none

- [ ] 1.1 Add `request.revised`, `request.changes-requested` and `request.withdrawn` with their payloads to `packages/contracts/src/events/catalog.ts` and update `packages/contracts/src/events/catalog.test.ts` (41 types, sample events) (spec domain-contracts: Domain event catalog)
- [ ] 1.2 Handle the new types in every exhaustive switch over `DomainEvent["type"]` that `bun run typecheck` or `bun run lint` reports (known: `packages/usage/src/store/facts-projector.ts`)

## 2. Package scaffold, domain model and required context

Blocked by: 1

- [ ] 2.1 Create `packages/requests` from `packages/sample` with entries `.`, `./user`, `./fakes`, `./testing` and the five allowed dependencies; add it to the root `package.json` devDependencies; add `tests/repo/requests-entries.test.ts` (Requests package)
- [ ] 2.2 Add `tests/repo/requests-guard.test.ts`: pure domain rule and the `./user` import rule (static, dynamic, re-export, relative path) (Requests package; Only the user answers)
- [ ] 2.3 Domain types in `packages/requests/src/domain/`: Request, subject, origin, content, option, claim, round, message, state, error codes (design D2)
- [ ] 2.4 `validateNewRequest`: valibot shape, subject/kind rules (`invalid-subject`), required context with every missing field (`incomplete-request`), gate options set to `approve`, gate evidence beyond change/session, own answer only for questions (Request kinds and subjects; Required context)
- [ ] 2.5 Pure helpers: claim support from resolutions, content version from revision and resolutions (skipping `change`/`session`) (Briefing claims; Content version and staleness)

## 3. Domain decisions

Blocked by: 2

- [ ] 3.1 `decideOpen` (round 1, revision 1, `request.opened`), `decideRevise` (same round or next round after Request changes, `not-the-asker`, `request-closed`, `request.revised`) (Opening a request; Revising a request)
- [ ] 3.2 `decideAnswer` with the refusal order `invalid-answer`, `request-closed`, `awaiting-revision`, `unknown-option`, `stale`, `open-findings`; own answers; actor `user` (Answering a request)
- [ ] 3.3 `decideRequestChanges` (notes, `no-asker`, round outcome, `request.changes-requested`), `decideDiscuss`/`decideReply`, `decideWithdraw` (Request changes and rounds; Discussion does not answer; Withdrawal)
- [ ] 3.4 Gate findings rule as a pure function over a findings report (`open-findings`, `ran: false` passes) (Gate refused with open review findings)

## 4. Ports, fakes and repositories

Blocked by: 3

- [ ] 4.1 Ports in `packages/requests/src/server/ports.ts`: `RequestRepository`, `EvidenceResolver`, `ReviewFindings`, `RequestInputs`, `MainSessionOf`, `AnswerDrafts` (design D4–D8)
- [ ] 4.2 In-memory repository and a fake of every port in `src/fakes/`
- [ ] 4.3 Repository contract suite in `src/testing/` (insert, idempotency key, optimistic save, rounds, messages, listWaiting, listByItem, gate lookups) run against the fake
- [ ] 4.4 SQLite migrations (module `requests`) and Kysely repository in `src/store/`, passing the same suite (Requests are stored and traced; design D11)

## 5. Requests service: agent and application side

Blocked by: 4

- [ ] 5.1 `run-command.ts`: gather port facts outside the unit, decide and save inside it (one re-decide on a lost version), publish after commit, effects after commit (design D13); `createRequestsService`: `open` (validation, evidence resolution `unresolved-evidence`, gate findings, `gate-already-open` after the idempotency key), `revise`, `reply`, with `transact`, `publishAfterCommit`, spans and id-only logs (Opening a request; Evidence must resolve; Revising a request)
- [ ] 5.2 Reads `get` (one resolver call over evidence and claim references, at most one findings call), `listWaiting` (excludes awaiting revision), `listByItem` (Lists for the UI; Briefing claims)
- [ ] 5.3 Queries `gateApproved`, `gateRequested`, `raiseIterationStuck`, `stuckAnswer`, `openBlockingByChange` (Gate and Stuck queries for changes)
- [ ] 5.4 `withdrawOpenOf(changeId)` and `attachRequestLifecycle(bus, service)` for `change.abandoned` / `change.merged` (Withdrawal)
- [ ] 5.5 `requestItemSource` for the reference index (Request reference items)

## 6. User answers entry

Blocked by: 5

- [ ] 6.1 `createUserAnswers` in `src/user/`: `answer`, `requestChanges`, `discuss`; Inputs to the asker or the change's main session (skip and log when none); draft cleared after a successful answer or Request changes, kept on refusal (Answering a request; Request changes and rounds; Inputs reach the asker)
- [ ] 6.2 Concurrency: lost optimistic write re-decided once; two concurrent answers give one success and one `request-closed` (Requests are stored and traced)

## 7. Composition

Blocked by: 6

- [ ] 7.1 Add the `requests` migrations to `apps/web/src/lib/server/composition/compose.ts` and the tables to `AppDatabase` in `tokens.ts`; add a requests service token
- [ ] 7.2 New `apps/web/src/lib/server/composition/requests-adapters.ts`: evidence resolver (change refs via the changes repository on the store, others via reference search), no-review findings default, Input sink, main session of a change (changes repository), drafts, and the `GateStatus`, `StuckRequests` (origin from the changes repository) and `open-request` `StatusSignalSource` adapters; the requests side never resolves the changes service (design D13)
- [ ] 7.3 Bind in `wire.ts`: requests service, its adapters as defaults of the changes service (signal source first, then the passed ones), the `request` item source first in the references projector, `RequestLifecycleToken` and `startRequests(scope)` called from `compose.ts` and the test support; remove `noGateStatus` and `inMemoryStuckRequests` from `changes-adapters.ts`; add `requestsMigrations` to the test store module lists (`tests/web/composition/wire.test.ts`, `tests/web/support/sessions.ts`, others reaching changes)
- [ ] 7.4 Composition tests in `tests/web/composition/`: migrations from an older data dir, Define gate approval moves the change, open request shows waiting-for-you, answer reaches the asker and clears the draft, abandon withdraws, iteration cap stores a Stuck request (composition-root: Composition root)
- [ ] 7.5 Run `bun run check`
