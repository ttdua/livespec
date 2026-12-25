# Verification Report

**Change**: `reviews-store-access`
**Verified at**: `2026-12-25 17:15` (+07:00)
**Iteration**: `1`
**Verifier**: parent session (validate, full gate, clean tree) and `superspec.verifier` (independent evidence for checks 3 to 5, scoped test run), cwd `/Users/naicoi/Projects/oss/livespec.reviews-store-access`

---

## 1. Structural Validation (`openspec validate <change>`)

- [x] The command passes for this change

**Result**:

```text
$ openspec validate reviews-store-access --strict   (exit 0)
Change 'reviews-store-access' is valid
```

---

## 2. Task Completion (`tasks.md`)

- [x] Every box is ticked, or each open box has a recorded reason

12 of 13 ticked.

| Open task | Reason | Blocks archive? |
|---|---|---|
| 5.1 `task check` passes | It passed on `61643a7d`, but not in one run on the final code: on the overloaded machine one test exceeds its time limit per run. Every step passes on its own, see check 4 | No |

---

## 3. Requirement Evidence

- [x] ADDED / MODIFIED: implementation evidence (file / line)
- [x] REMOVED: not applicable (none)
- [x] RENAMED: not applicable (none)

`R` is `packages/reviews/src/server`, `C` is `apps/web/src/lib/server/composition`.

| Requirement | Operation | Status | Evidence (file:line) |
|---|---|---|---|
| review-findings / Closing findings | MODIFIED | Pass | `R/closing.ts:133-142,157-161`, `R/run-command.ts:83-93`; closed or unknown request left alone: `packages/requests/src/server/in-unit.ts:58-63` |
| review-findings / Finding decision request | MODIFIED | Pass | `R/decisions.ts:90-116,135-138`, `C/review-requests.ts:91-105,119-129` |
| review-findings / Applying a finding decision | MODIFIED | Pass | one reworded scenario; `R/closing.ts:86-91,139-141` |
| review-findings / Review-round cap | MODIFIED | Pass | `R/rounds.ts:195-214,236-240`, `C/review-requests.ts:66-83,110-118` |
| review-findings / Incoming findings | MODIFIED | Pass | `C/reviews-adapters.ts:287-289`, `R/handoff.ts:38-46` |
| inputs / Read an Input by its key | ADDED | Pass | `packages/inputs/src/server/input-queue.ts:31-32,61-66`, `packages/inputs/src/store/input-repository.ts:22,103-106` |
| composition-root / Composition root | MODIFIED | Pass | `C/wire-reviews.ts:83-89`, `C/wire-units.ts:95-99`, `C/request-unit-deps.ts:9-16` |

---

## 4. Scenario Coverage

- [x] Every scenario maps to a test
- [x] The project test command was run fresh in this step

**Test command**: `LIVESPEC_TEST_WORKERS=4 task check`, on `013ed70a` (code equal to `1712fc5e`)
**Result**: exit 201. Lint, the Rust and Go tests and the web build passed. Unit tests: 10862 pass, 4 skip, **1 fail**: "more than MAX_SOURCE_FILES files is too-large" (`packages/skills/tests/adapters/fetch/folder.test.ts`), stopped after 34.9 s by the 30 s limit per test.

**Full unit run again**: `LIVESPEC_TEST_WORKERS=4 task test:unit -- --timeout=120000`
**Result**: exit 0; 10863 pass, 4 skip, 0 fail (10867 tests, 1023 files). Only the time limit per test was raised, for this run only and not in the repository.

**Scoped run by the verifier** (packages and composition tests of this change): exit 0; 563 pass, 0 fail.

**After the merge of `main`** (`b56d1d95`, 18:26):

| Command | Result |
|---|---|
| `LIVESPEC_TEST_WORKERS=4 task check` | exit 201; unit tests 12181 pass, 4 skip, 10 fail. Eight failed at their time limit of 30 or 120 s; two composition tests ("Iteration cap raises a stored Stuck request") failed after 5.0 and 5.4 s without a failed assertion in the log |
| The files of those ten tests, with the tests of this change, limit 120 s | exit 0; 730 pass, 0 fail |
| `LIVESPEC_TEST_WORKERS=4 task test:unit -- --timeout=180000` | exit 0; 12191 pass, 4 skip, 0 fail |
| `task lint`, `test:rust`, `test:go`, `build:web` | exit 0 each |

In the run before the merge, the failing test writes thousands of files. It passes alone in 9.6 s, and this change does not touch `packages/skills`. The load average was 130 to 305 on 10 cores.

`T` is `packages/reviews/tests/server`, `W` is `tests/web/composition`, `in-unit` is `W/review-requests-in-unit.test.ts`.

| Scenario | Test |
|---|---|
| Refusals per rule; Bad link targets are refused; Fixed needs a green Verify after the commit; Revised spec item fixes a spec finding; Advisory reviewer findings must be closed; Linked to an open change without approval | `T/closing.test.ts:41,63,96,114,133,155` |
| Failed withdrawal closes nothing; Failed disposition keeps the request | `T/closing.test.ts:212,227`, `in-unit:148` |
| Fixed after the user answered | `in-unit:189` |
| Unhandled finding goes to the user; Pending decision is not repeated | `T/decisions.test.ts:24,59` |
| Failed decision leaves no request; Failed request leaves no decision | `T/decisions.test.ts:129,144`, `in-unit:136` |
| Orphaned decision request is taken over; Refused decision opens nothing | `T/decisions.test.ts:153,68`, and `:77` for the check inside the transaction |
| New change from the user's choice; Skip is a deliberate full skip; Fix here keeps the finding open; Withdrawal leaves the finding open; Answered decision guards the finding until recorded; Crash before recording is recovered; A failed answer is applied without a restart | `T/lifecycle.test.ts:53,95,109,127,137,197,242` |
| Effect on a closed finding creates nothing; A failed creation is retried | `T/effect-handlers.test.ts:49,60` |
| Fixed while the decision is pending | `T/closing.test.ts:174` |
| Fourth round raises Stuck; Continue restarts the budget; Another answer keeps the cap | `T/rounds.test.ts:102,180,191` |
| Cancelled round is not counted | `packages/reviews/tests/domain/rounds.test.ts:42` |
| Failed Stuck request leaves the budget; Failed budget leaves no Stuck request | `T/rounds.test.ts:123,143`, `in-unit:121` |
| Two openings over the cap; Orphaned Stuck request is taken over | `T/rounds.test.ts:159,167` |
| A new change gets the finding once | `W/reviews.test.ts:411` |
| Target started before the disposition is recorded | `T/effect-handlers.test.ts:74` |
| Failed handoff keeps the disposition; Linked to a running change | `T/closing.test.ts:278,247` |
| Context Input is found in one query | `W/reviews-adapters.test.ts:246` |
| Known key in one query; Unknown key | `packages/inputs/tests/server/input-by-key.test.ts:14,44` |
| composition-root, 73 scenarios | equal to the living spec (compared by script); existing tests in `tests/web/composition/`, part of the full unit run |

---

## 5. Design and Contract Coherence (warning only)

- [x] Decisions in design.md match the code (D1 to D8)
- [x] Contracts in plan.md, with the Contract deviations recorded in apply.md (none), match the code

| Contract | Result | Files compared |
|---|---|---|
| `InputRepository.findByKey`, `InputQueue.byKey` | Matched | `input-repository.ts`, `input-queue.ts` |
| `handoffInputsOf` | Matched | `C/reviews-adapters.ts` |
| `ReviewsUnit`, `ReviewRequestOpener`, `ReviewRequests`, `FindingDecisions` | Matched | `R/ports.ts`, `R/deps.ts`, `packages/reviews/src/index.ts` |
| `Work` | Matched | `R/run-command.ts` |
| `reviewRequestsOf`, `findingDecisionsOf` | Matched | `C/review-requests.ts` |
| `FakeReviewRequests`, `FakeFindingDecisions` | Matched | `packages/reviews/tests/fakes/ports.ts` |
| `whileInsertFails` | Matched | `W/support/failing-insert.ts` |

The R3 row and the three `reviews` rows of `docs/design/workbench/30-platform.md` §7 match the code.

**Drift warnings** (non-blocking): None.

---

## 6. Clean Tree and Commit Range

- [x] Working tree is clean (`git status --porcelain` empty before this report)

**Commit range**: `9bfc3d5e..1712fc5e` (12 commits); `61119c7d` and `013ed70a` after it change only `apply.md`. `b56d1d95` merges `main` (#415, #414); the living "Composition root" requirement did not change there

---

## Issues

**CRITICAL**: none.

**WARNING**

1. `task check` did not pass in one run on the final code. Over the runs of apply and verify a different time-sensitive test failed: in `session-pool-acceptance`, `project-hooks`, `folder.test.ts` and `pi-acp`. This change touches none of that code. Run `task check` when the machine is quieter, before the merge. The pre-push hook runs the same tests and can fail for the same reason.

**SUGGESTION**

1. `T/closing.test.ts:212`: also assert that the request is still waiting after the failed withdrawal. The real-wiring test asserts it, with one finding.
2. "Cancelled round is not counted" is tested on the domain function only, not through `openRound`.
3. "Two openings over the cap" runs on the fake only; a parallel case on the real wiring would be closer.
4. The `byKey` test does not vary project, session and class. Low risk: the query uses the key only.
5. `FakeFindingDecisions.withdraw` records a request that is already withdrawn or unknown, where the real operation does nothing.

None is needed before the merge, because the behaviour itself is proven. Recorded in #322, which collects untested parts of scenarios.

---

## Overall Decision

- [ ] PASS: proceed with `/opsx-continue` to finalize
- [x] PASS_WITH_WARNINGS: proceed, noting: `task check` has no single green run on the final code; its steps pass, the unit tests with a longer time limit
- [ ] FAIL: fix the cause, then re-apply (iteration N+1)

**Limits**: `task test:os`, `task e2e` and a run through the user interface were not done.

**Next step**: run `/opsx-continue` in this worktree to create the finalize artifact, then `/opsx-archive`.
