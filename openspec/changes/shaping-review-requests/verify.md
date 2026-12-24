# Verification Report

**Change**: `shaping-review-requests`
**Verified at**: `2026-12-24 09:50`
**Iteration**: `1`
**Verifier**: `superspec.verifier` (checks 1 to 6, read-only) and the parent session (full test runs, spot checks, this receipt)

Paths: `R` = `packages/requests/src`, `S` = `packages/shapings/src`, `C` = `apps/web/src/lib/server/composition`.

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

**Result**:

```text
Change 'shaping-review-requests' is valid (exit 0)
4 warnings: requirement text longer than 500 characters
(composition-root 1, requests 1, shaping 2)
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

21 of 21 boxes are ticked. The deliverable of each group was found in the tree.

| Open task | Reason | Blocks archive? |
|---|---|---|
| none | | |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: not applicable, the change removes no requirement
- [x] RENAMED: not applicable, the change renames no requirement

| Requirement | Operation | Status | Evidence (file:line) or reason |
|---|---|---|---|
| composition-root / Shaping review wiring | ADDED | Pass | `C/shapings-adapters.ts:75-104`, `C/reviewed-shapings.ts:15-60`, `C/wire-requests.ts:70-94` |
| composition-root / Composition root | MODIFIED | Pass | `C/wire.ts:363`, `C/wire-shapings.ts:63-64`, `C/wire-requests.ts:59-62` |
| references-search / Reference kinds and prefixes | MODIFIED | Pass | `packages/references/src/domain/kinds.ts:3,20` |
| requests / Shaping review decides its Shaping | ADDED | Pass | `R/server/review-answers.ts:23-126`, `R/server/ports.ts:106-127`, `R/user/answers.ts:78-92` |
| requests / Withdrawal inside a caller's transaction | ADDED | Pass | `R/server/in-unit.ts:48-67` |
| requests / Required context | MODIFIED | Pass | `R/domain/validate-request.ts:81-90,100` |
| requests / Answering a request | MODIFIED | Pass | `R/domain/answer.ts:61,73-96`, `R/server/review-answers.ts:78,98` |
| requests / Request changes and rounds | MODIFIED | Pass | `R/domain/rounds.ts:38-49`, `R/domain/request.ts:63`, `R/store/rows.ts:63,95`, `R/domain/decision.ts:86-90` |
| requests / Inputs reach the asker | MODIFIED | Pass | `R/server/input-effect.ts:43-53` |
| requests / Gate decision milestone | MODIFIED | Pass | `R/domain/milestone.ts:10` |
| requests / Gates are not opened inside a caller's transaction | MODIFIED | Pass | `R/server/in-unit.ts:31-32` |
| shaping / Shaping reference items | ADDED | Pass | `S/server/item-source.ts:9-57`, `S/domain/reference-version.ts:3-15` |
| shaping / Review request content | ADDED | Pass | `S/domain/review-content.ts:13,47-81`, `S/server/commands.ts:173-190` |
| shaping / Shapings package | MODIFIED | Pass | `packages/shapings/package.json:7-19`, `S/index.ts:39` |
| shaping / Shapings service surface | MODIFIED | Pass | `S/server/shapings-service.ts:54-70` |
| shaping / Shapings ports | MODIFIED | Pass | `S/server/ports.ts:85-100` |
| shaping / Shaping review request | MODIFIED | Pass | `S/server/commands.ts:200-218`, `S/domain/review.ts:21-46` |
| shaping / User decides the review | MODIFIED | Pass, with W1 | `S/review/decisions.ts:44-104`, `S/domain/review-guard.ts:7-33`, `tests/repo/shapings-guard.test.ts:102-112` |
| shaping / Approval creates the changes | MODIFIED | Pass | `S/server/approve.ts:32-150` |
| shaping / Approval is all or nothing | MODIFIED | Pass | `R/server/review-answers.ts:77-78`, `S/server/approve.ts:85,107` |
| shaping / Decline | MODIFIED | Pass | `S/server/commands.ts:229-244` |
| shaping / Shapings version | MODIFIED (scenario) | Pass | `S/server/run-command.ts:101-126` |
| shaping / Shapings persistence | MODIFIED (scenario) | Pass | `S/server/run-command.ts:163-176` |
| shaping / Traced Shaping commands | MODIFIED | Pass | `S/review/decisions.ts:47,74,90` |
| usage-metrics / Workflow facts | MODIFIED | Pass | `packages/usage/src/store/facts-projector.ts:9-15,63-71` |
| usage-metrics / Time per phase and waiting | MODIFIED | Pass | `packages/usage/src/domain/metrics/time.ts:46-57` |
| ui-chat / Threads, Routing line | MODIFIED (wording) | Pass | `apps/web/src/lib/features/chat/components/MessageItem.svelte:49-50`, `apps/web/src/lib/features/chat/domain/routing-line.ts:20`; no new behaviour demanded |
| ui-shell-dialogs / Interactive references | MODIFIED (wording) | Pass | `apps/web/src/lib/features/references/components/ShapingLabel.svelte`; no new behaviour demanded |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh in this step

All runs are on `a4d0c23e`.

| Command | Exit | Result |
|---|---|---|
| `task check` (lint, all tests, web build) | 0 | bun 8896 pass, 4 skip, 0 fail in 902 files; cargo and go pass |
| `task e2e:playwright` | 0 | 173 passed |
| `task e2e:journeys:replay` | 0 | 176 passed, 220 replayed, none stale |
| `bun test` on references, shapings, requests, usage (verifier) | 0 | 790 pass, 0 fail |
| `bun test` on the four new or changed web and repo files (verifier) | 0 | 50 pass, 0 fail |

`task test:os` was not run. It covers the sandbox, which this change does not touch, and runs in the pre-push hook.

New or changed scenarios. The verifier read each test and found that its assertions prove the THEN:

| Scenario | Test |
|---|---|
| Submitted brief can be read as a request; Approving the review creates the changes; Refused approval leaves both open; Request changes starts the next round; Source added during the review; Progress does not make the review stale; Declining withdraws the review; A failure on either side leaves both unchanged (8 cases); Failed session still gets the notes | `tests/web/composition/shaping-reviews.test.ts` |
| Any resolution order (3 cases) | `tests/web/composition/reviewed-shapings-adapter.test.ts` |
| Default project forge carries the Shaping effects; Approved Shaping reaches the forge through the outbox | `tests/web/composition/wire.test.ts` |
| Shaping kind | `packages/references/tests/domain/kinds.test.ts` |
| Approval decides both; Refused approval keeps the request open; Refused creation keeps both codes; Source added before the answer is stale; Failed request write undoes the Shaping; Concurrent review answers; Request changes closes a Shaping review; Shaping review notes reach the current session; Shaping review answer carries gate | `packages/requests/tests/user/review-answers.test.ts` |
| Withdrawal commits with the caller; Closed or unknown request; Shaping review opens inside a unit | `packages/requests/tests/server/in-unit.test.ts` |
| Shaping review cites only its Shaping | `packages/requests/tests/validate/validate-request.test.ts` |
| Shaping is indexed; Progress and the brief keep the version; A new source raises the version; Declined Shaping is indexed closed | `packages/shapings/tests/server/item-source.test.ts` |
| Briefing holds the brief and the findings; No-change brief; Title with a line break | `packages/shapings/tests/domain/review-content.test.ts` |
| Withdrawing twice changes nothing | `packages/shapings/tests/fakes/ports.test.ts` |
| Another request does not decide the Shaping; Late review answer after decline | `packages/shapings/tests/review/decisions.test.ts` |
| Every command writes in one transaction | `packages/shapings/tests/server/commands.test.ts`, `packages/shapings/tests/review/decisions.test.ts` |
| Blank change-request note; Brief opens the review; Decline during review; Failed withdrawal keeps the Shaping in review; Refusals keep the version; Refused command is traced | `packages/shapings/tests/server/commands.test.ts` |
| An agent cannot approve | `packages/shapings/tests/server/commands.test.ts`, `tests/repo/shapings-guard.test.ts`, `tests/repo/shapings-entries.test.ts` |
| Entries resolve | `tests/repo/shapings-entries.test.ts` |
| Closed review and withdrawal end the waiting | `packages/usage/tests/store/facts-projector.test.ts` |

Scenarios copied unchanged follow "Scenario → test" in `plan.md`. A script checked its 106 names: every file exists, and four names differ (W2). The unchanged scenarios of "Composition root" are mapped there to a folder, not one by one. They were not checked individually; their suite passes.

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md, match the code

| Entry | Result | Compared with |
|---|---|---|
| D1 to D3, D5 to D10 | matched | `C/reviewed-shapings.ts`, `R/server/review-answers.ts`, `S/domain/reference-version.ts`, `S/domain/review-content.ts`, `R/domain/rounds.ts` |
| D4 separate `review` entry with an import guard | warning W1 | `S/review/index.ts`, `tests/repo/shapings-guard.test.ts` |
| `REFERENCE_KINDS`, `KIND_PREFIXES`, `referenceVersion`, `shapingItemSource` | matched | `kinds.ts`, `reference-version.ts`, `item-source.ts` |
| `ReviewContent`, `reviewContent`, `ShapingReviews<U>` | matched | `review-content.ts`, `S/server/ports.ts:85-100` |
| `ReviewDecisionRequest`, `approveInUnit`, `requestChangesInUnit`, `shapingVersionInUnit`, `@livespec/shapings/review` | matched | `S/review/decisions.ts:30,68,84,96`, `packages/shapings/package.json:8` |
| `ShapingsService` | matched | `S/server/shapings-service.ts` |
| `RequestState`, `RequestErrorCode`, `withdrawInUnit` | matched | `R/domain/request.ts:63,110`, `R/store/rows.ts`, `R/server/in-unit.ts:48` |
| `ReviewedShaping`, `ReviewedShapings`, `MainSessionOf`, `UserAnswersDeps` | matched | `R/server/ports.ts:95-127`, `R/server/deps.ts:36` |
| `answerReview`, `requestReviewChanges` | matched | `R/server/review-answers.ts:104,117` |
| `reviewedShapingsOf`, `shapingSessionOf`, `shapingReviewsOf`, `BoardSeedPorts` | matched | `C/reviewed-shapings.ts`, `C/shapings-adapters.ts:92`, `board-seed-steps.ts:17-19` |
| Deviations: `RequestUnit`, `ShapingsDepsToken`, `requestUnitDepsOf` | matched | `R/server/ports.ts:26`, `C/wire-shapings.ts:43`, `C/request-unit-deps.ts:9` |

**Drift warnings** (non-blocking): W1.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean

**Commit range**: `84030864..a4d0c23e` (16 commits), before the commit of this receipt

---

## Issues

**CRITICAL**: none.

**WARNING**

- **W1: the import guard misses test folders of other packages.** "User decides the review" says any module under `packages/` outside `packages/shapings`. The guard scans only `packages/*/src` and `apps/web/src` (`tests/repo/shapings-guard.test.ts:104-107`), while the guard of `@livespec/requests/user` also scans `packages/*/tests`. No file breaks the rule today. Recommendation: add `packages/*/tests/**/*.ts` to the list.

**SUGGESTION**

- **W2: four rows of "Scenario → test" in `plan.md` are inexact.** The behaviour is tested in each case. "Shaping review notes reach the current session" is in `user/review-answers.test.ts`; the tests of "Prefix and name identify the same kind", "Unknown kind is refused" and "Entries resolve" have other names. The table in section 4 is correct for the new and changed scenarios. No action needed.

Findings that other work tracks are listed in `apply.md` (#343, #344, #53, #238).

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: the import guard is narrower than its requirement (W1); nothing breaks the rule today
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Next step**:

Run `/opsx-continue` in this worktree to create the finalize artifact. W1 can be fixed before that in a second apply iteration.
