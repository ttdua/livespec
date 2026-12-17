# Apply Receipt

> Generated at the end of the apply phase to mark code-implementation
> complete and provide verify with the state it needs.
> Overwritten on each apply iteration; iteration counter grows.

**Change**: `review-findings`
**Iteration**: `1`
**Applied at**: `2026-12-17 23:40`
**Executor**: `subagent-driven-development`

Implementer seat: `superspec.implementer`. Task review seat and final whole-branch review: `superspec.task-reviewer`.

---

## Workspace

- **Worktree path**: `/Users/naicoi/Projects/oss/livespec.review-findings`
- **Worktree branch**: `review-findings`
- **Feature branch**: `change/review-finding`
- **Base branch**: `main`

---

## Commits

- **Range**: `62a9c80b..HEAD` (HEAD is the commit that adds this receipt; before it, `f599a0fc`)
- **Count**: `28` (27 before this receipt)

---

## Tasks

- **Completed**: `35 of 35` checkboxes in tasks.md flipped to `- [x]`
- **Remaining**: none

---

## Contract deviations

> Contracts changed during apply, each with its reason. Cumulative:
> keep entries from earlier iterations. Write `none` if there are none.
> No `public` contract changed without a user decision. The one scope addition (input limits) was approved by the user after the final review.

- `Round.openedAt` / `completedAt`: `Date` (not string), like units receipts. Internal.
- Domain validation: hand-written guards instead of Valibot, because the domain purity guard allows only `@livespec/contracts` imports. `DispositionFacts.at`, `ChangeFact` (`domain/change-fact.ts`), `ReviewIssue` in `errors.ts`, and `decideOpen` details `{ requestId?, findingIds? }`. Internal.
- `ReviewsService` is declared incrementally. Helper types `StuckAnswer`, `DecisionAnswer` and `ShapingFact` are added. The `openRound` input has `advisory` default `false`. A failed `FindingDecisions.withdraw` after commit is logged and does not fail `closeFindings`. Internal.
- `attachReviewsLifecycle(deps, wake?)`: no service argument, plus an optional `wake` callback. A pure `findingDecisionContent(req, mainSession?)` builds the decision request content, and the composition adapter uses it. `Written.effects` lets a write enqueue outbox effects in its transaction. The handoff moved to `server/handoff.ts`. The new change's priority falls back to `normal` when the origin is unknown. Internal and additive.
- `RoundView.findings` is `FindingView = Finding & { disputed }`. The reviews-local structural adapter types (`ReviewsExitCheck`, `ReviewsFindingsReport`, `ReviewsUnitReviews`, `IncomingFinding`) are exported from the package. Internal.
- Migration renamed `202612280000_reviews_create_tables` → `202612290000_reviews_create_tables`, so it sorts after the already-run `202612280000_shapings_source_content` (existing data dirs refused it otherwise). Internal; never shipped.
- New composition seams `AppAdapters.reviewsExitCheck` and `UiAdapters.reviewsExitCheck` (the spec's "reviews exit check passed to the wiring"). The dev fixtures set them to no-issue, as they do for units. `ReviewsLifecycleToken` was added, and `review-requests.ts` is a separate adapter file. Internal.
- Added after the final review (spec and design updated first, user-approved):
  - New `batch-too-large` error and input limits.
  - New outbox effect `reviews.resume`, which runs `resumeDecisions` after an answer fails 4 times in the handler.
  - `ItemRefusal.issues` set on verdict, rebuttal and disposition refusals.
  - Unknown deferred targets listed with placeholder values and `handoffLost`.

  Internal; the spec scenarios were added in `86e88128`.

---

## Lanes

> One row per plan task. Lane branch is `<change-name>--task-<N>` or
> `sequential`. The Commit range above covers the lane merges too.

| Task | Lane branch | Lane range | Review | Merge commit |
|---|---|---|---|---|
| Task 1 | sequential | `62a9c80b..1e7b5364` | Approved | n/a (sequential) |
| Task 2 | sequential | `77db8c5f..97ce0402` | Approved | n/a |
| Task 3 | sequential | `0145e609..4c3de58b` | Approved after fix round 1 | n/a |
| Task 4 | sequential | `b9b48426..ea8f9a01` | Approved | n/a |
| Task 5 | sequential | `3c1b817e..bdcc903d` | Approved | n/a |
| Task 6 | sequential | `82b0df16..774b7bdb` | Approved | n/a |
| Task 7 | sequential | `340fc316..2acef6c1` | Approved | n/a |
| Task 8 | sequential | `aa62bf04..d0098875` | Approved after fix round 1 | n/a |
| Task 9 | sequential | `f3c7ef39..9ef55f18` | Approved | n/a |
| Final review fix wave | sequential | `86e88128..5385f46b` | Final review "With fixes" → scoped re-review Approved | n/a |

Ruling: tasks 1–3 were eligible for parallel lanes but ran sequentially (one writer, small tasks; cost: wall-clock only). Tasks 7 and 8 ran sequentially because they share files.

---

## Validation (last runs)

- `bun run check` (typecheck, lint, format:check, test, build): green. Tests: 7182+ pass, 0 fail (final fix wave run).
- `bun run test:journeys:replay` (Chrome headless shell 159.0.8154.59): 124/124 pass. The script exits 1 only on a pre-existing `rm` permission error while cleaning `.e2e/data/skills` (read-only fixture files, gitignored output).

## Deferred minors (not blocking; from task and final reviews)

- reviews: `findingByDecisionRequest` read before the retry `try`; no delay between in-handler retries; unused `reviews.resume` payload `requestId`.
- reviews: `HandoffInputs.contextDelivered` scans all project Inputs (no keyed lookup); a crash between recording and handoff loses only the handoff Input (the finding stays in `incomingFindings`).
- reviews: `rounds.ts` facts via a closure; optional `stuck.ts` split; missing tests for a `raiseStuck` throw and a two-change verdict batch; fake vs SQLite ordering and upsert differences; `withPendingDecision` `LIKE` without recheck; route/dispose edge-case tests.
- requests/changes/contracts: test-clarity nits (redundant assertions, a validate-level `requiresNotes` default test, a shared closed-request error helper).

---

## Next step

Run `/opsx-verify`.
