## 1. Shapings as reference items

Blocked by: none

- [ ] 1.1 Reference kind `shaping` with prefix `sh` in `packages/references/src/domain/kinds.ts`; drop the comment in `packages/orchestrator/src/domain/target.ts` that says the kind does not exist
- [ ] 1.2 `referenceVersion` in `packages/shapings/src/domain/reference-version.ts`, derived from the timeline
- [ ] 1.3 `shapingItemSource` in `packages/shapings/src/server/item-source.ts`, with the `@livespec/references` dependency and the entry test updated; a test per scenario of "Shaping reference items"
- [ ] 1.4 Attach it to the references projector in `apps/web/src/lib/server/composition/wire.ts`

## 2. Shaping reviews in the requests module

Blocked by: 1

- [ ] 2.1 Request validation: a `shaping-review` cites exactly its own Shaping
- [ ] 2.2 The closed state `changes-requested`: domain, stored form and repository contract; Request changes on a Shaping review closes it without needing an asker, and its approval plans no Input
- [ ] 2.3 `openInUnit` accepts a Shaping review; `withdrawInUnit` in `packages/requests/src/server/in-unit.ts`
- [ ] 2.4 The usage facts projector ends a request's waiting on withdrawal and on Request changes of a Shaping review; the usage screen says `closed in` instead of `answered in`

## 3. Review decisions in the shapings module

Blocked by: 1

- [ ] 3.1 `reviewContent` in `packages/shapings/src/domain/review-content.ts`, with a test per scenario of "Review request content"
- [ ] 3.2 `ShapingReviews` gets the version, the content and `withdraw`; `submitBrief` passes them and `decline` withdraws; the fake stores and withdraws through the unit
- [ ] 3.3 The entry `@livespec/shapings/review` with `approveInUnit`, `requestChangesInUnit` and `shapingVersionInUnit`; `runCommand` shares its in-transaction part with them
- [ ] 3.4 Repository guard on imports of the entry

## 4. The answer decides the Shaping

Blocked by: 2, 3

- [ ] 4.1 Port `ReviewedShapings` and `FakeReviewedShapings`; `UserAnswersDeps`, the deps of the user answers with that port; `MainSessionOf.ofShaping` and its use by the Input effect
- [ ] 4.2 `answerReview` in `packages/requests/src/server/review-answers.ts`, called by the user answers for a Shaping review; tests for "Shaping review decides its Shaping" and "Shaping review notes reach the current session"
- [ ] 4.3 `reviewedShapingsOf` and `shapingSessionOf` in the composition root, the port bound to the user answers only; a test for "Any resolution order"

## 5. Real review requests, end to end

Blocked by: 4

- [ ] 5.1 `shapingReviewsOf` replaces `statelessShapingReviews`; the description of `submit_shaping_brief` no longer says the request is not stored
- [ ] 5.2 Remove `approve` and `requestChanges` from the Shapings service; its tests decide through the `review` entry
- [ ] 5.3 The development board seed and the composition tests approve through the review request
- [ ] 5.4 `tests/web/composition/shaping-reviews.test.ts`: a test per scenario of "Shaping review wiring", with forced failures on both sides

## 6. Docs and the full check

Blocked by: 5

- [ ] 6.1 `docs/design/workbench/30-platform.md` §7: the R3 text and the table rows for the review request, its answer and its withdrawal
- [ ] 6.2 `task check`, `task e2e:playwright` and `task e2e:journeys:replay` pass; journeys made stale by the stored review request are recorded again
