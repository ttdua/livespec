## 1. Contracts: review ids and reviews.changed event

Blocked by: none

- [x] 1.1 Add `reviews.changed` (`changeId`, `version`) to the domain event catalog in `packages/contracts/src/events/catalog.ts` and `EVENT_TYPE_KEYS`; update `catalog.test.ts` (48 types, payload scenario, sample)
- [x] 1.2 Add `review` and `finding` to `ID_KINDS` with `ReviewId` and `FindingId`; extend the ids tests
- [x] 1.3 Handle the new type in every exhaustive switch the typecheck reports

## 2. Requests: notes-required options, finding decisions, withdraw

Blocked by: none

- [x] 2.1 Add optional `requiresNotes` to request options (domain type, `validate/validate-request.ts`, store mapping); default false
- [x] 2.2 Refuse an answer to an option with `requiresNotes` and empty notes with `invalid-answer` (`domain/answer.ts`)
- [x] 2.3 Add `withdraw(id, reason)` to the requests service (`server/requests-service.ts`, `server/commands.ts`), refusing answered or withdrawn requests with `request-closed`
- [x] 2.4 Test a finding-scoped `scope-decision` request: idempotent key, origin, four options, `answer` trigger on the answer Input
- [x] 2.5 Update the gate findings scenario to dispositions `fixed` and `rejected` (`domain/findings.test.ts`, gate read tests)

## 3. Changes: incoming findings in the context Input

Blocked by: none

- [x] 3.1 Add the `IncomingFindings` port to `packages/changes/src/server/ports.ts` and `deps.ts`, with a fake in `fakes/ports.ts` (default: none)
- [x] 3.2 Append the `Incoming findings` section to the context Input text in `server/start.ts` (`deliverContext`), for Start and `ensureMainSession`; no section when the port returns none

## 4. Reviews package: skeleton, domain types and store

Blocked by: 1

- [x] 4.1 Scaffold `packages/reviews` from `packages/units` (package.json with root, `fakes`, `testing` entries; allowed deps only); add `tests/repo/reviews-entries.test.ts` and `tests/repo/reviews-guard.test.ts`
- [x] 4.2 Domain types: round, subject key, finding (severity, category, location, evidence, fix), routing proposal, verdict history, rebuttals, decision link, dispositions
- [x] 4.3 Store: `reviews` migrations (rounds, findings with item version, budget, version), schema, SQLite repository, in-memory repository, shared repository contract suite run against both

## 5. Reviews pure rules

Blocked by: 4

- [ ] 5.1 Pure routing function with ordered rules and path matching
- [ ] 5.2 Pure finding validation (per item, field issues) and disposition validation with the ordered refusals
- [ ] 5.3 Pure round rules: numbering per subject key across iterations, re-review rule, cap decision (Stuck key with attempt counter)
- [ ] 5.4 Pure clean/exit evaluation per phase id (open findings any iteration, open rounds, `review-missing`, `review-stale` only with `review-clean`; unit rounds not head-checked)

## 6. Reviews service: rounds, findings, verdicts, closing

Blocked by: 5

- [ ] 6.1 Ports (`ChangeFacts`, `ChangeHeads`, `UnitFiles`, `FixEvidence`, `ReviewLimits`, `ReviewRequests`, `FindingDecisions`, `FollowUpWork`, `ShapingFacts`, `HandoffInputs`) and their fakes; service deps and `run-command` transaction with optimistic retry, `reviews.changed` version, publish after commit, traced spans
- [ ] 6.2 `openRound` with refusal order, head pinning, re-review rule and review-round cap with Stuck requests
- [ ] 6.3 `submitFindings` (batch, per-item answers, routing stored with severity raise) and `completeReview` (`review.finished` payload)
- [ ] 6.4 `submitVerdicts` (batch, per-item answers, history, `disputed`) and `rebutFindings` (batch) with `finding-not-found` and `finding-closed`
- [ ] 6.5 `closeFindings`: `fixed` (green merged unit receipt at the commit or a descendant, reference version later than at submit), `rejected`, `moved-to-change` (`invalid-target`, `target-not-open`), refusals in order, withdraw of a pending decision on `fixed`, handoff Input when the target's context Input exists

## 7. Reviews service: finding decisions

Blocked by: 6

- [ ] 7.1 `requestFindingDecision` with the request content mapping, `decision-pending` and `finding-closed`
- [ ] 7.2 Lifecycle subscription to `request.answered` and `request.withdrawn`: `fix-here` re-route, `skip` → `rejected` with notes, `new-change`/`shaping` recorded with an outbox effect `reviews.follow-up`
- [ ] 7.3 Effect handler: re-read the finding, create the change or Shaping through `FollowUpWork` with key `finding:<id>`, record the disposition, handoff when the target's context Input is already enqueued; nothing when the finding is closed
- [ ] 7.4 `resumeDecisions` for answers missed by the subscription; idempotent

## 8. Reviews reads, adapters and item source

Blocked by: 6

- [ ] 8.1 `listFindings(changeId)` with a fixed number of queries
- [ ] 8.2 `listDeferredFindings(projectId)` with live target state, Shaping-created changes and `handoff-lost`
- [ ] 8.3 `incomingFindings(changeId)`
- [ ] 8.4 Adapters: `PhaseExitCheck` (source `reviews`), `ReviewFindings.ofPhase` (all iterations, open `round:` entries), `UnitReviews.ofChange`
- [ ] 8.5 `finding` item source on `reviews.changed`, upserting only changed items

## 9. Composition root wiring

Blocked by: 2, 3, 7, 8

- [ ] 9.1 Register `reviewsMigrations`; add the reviews service token and build it in a new `wire-reviews.ts` from store repositories, packs, units repository, Verify runner, `GitPort`, requests service, lazily resolved changes and shapings services, Shapings repository and Input queue
- [ ] 9.2 Replace `noReviewFindings` and `noUnitReviews` defaults with the reviews adapters; append the reviews exit check after the units one; add the `finding` item source; bind `IncomingFindings` for changes
- [ ] 9.3 Merge the `reviews.follow-up` effect handler into the dispatcher's handlers and wake it on `reviews.changed`; resolve every cross-module adapter lazily; attach the lifecycle subscription and run `resumeDecisions` at start; remove on disposal
- [ ] 9.4 Composition tests: migrations on an old data dir, exit check bound, gates and units read reviews, follow-up handler, resume at start
