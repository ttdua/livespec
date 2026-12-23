# Guard Helper Deadlines Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** A test can no longer hide a wall-clock deadline behind a helper parameter, and the probe tests of issue #292 no longer have one.

**Architecture:** `injectedDeadlines` in `tests/repo/determinism-scan.ts` also reads the parameter position of `timeoutMs` in helpers of the same file and reports numeric arguments at that position. `failure()` in the ACP probe tests injects `ManualTimers`.

**Tech Stack:** Bun, TypeScript, `bun:test`.

## Global Constraints

- The code already exists uncommitted in the worktree of branch `bug/issue-292`; it was written test first before this change was opened. Apply checks it against each step and changes it only where a step fails.
- **Workspace:** apply, verify and finalize all run in the existing worktree `/Users/naicoi/Projects/oss/livespec.bug-issue-292` on branch `bug/issue-292`. No worktree or branch `guard-helper-deadlines` is created: a new one would start from HEAD without the uncommitted code. A later run that finds no branch `guard-helper-deadlines` uses this worktree; `apply.md` records it.
- **Finalize:** worktree branch and feature branch are the same, so the merge-back steps do not apply. Finalize uses the schema's escape hatch, Option 2 of `finishing-a-development-branch`: code review gate on the diff against `main`, then push and a new PR against `main`. The worktree stays until the PR is merged.
- **Base commit:** `3c5fae25`, the commit this branch starts from.
- The change ships in the same PR as the fix for #292.
- No timeout is raised, no retry is added, no file under `packages/*/src` changes.
- No new lint suppression.

## Review Focus

1. Commas inside an argument (`failure({ a: 1, b: 2 }, 500)`, `failure(() => reply(a, b), 30)`) must not shift the position → unit tests "flags the deadline whatever outcome the test asserts" and "flags an arrow helper with a default deadline" (its call gains the commas in Task 1 Step 2).
2. Commas inside a parameter type (`Record<string, unknown>`) must not shift the position → the same first test, whose helper declares that type.
3. A number that is not the deadline must not be reported → "ignores numbers in other positions, other functions and methods".
4. One injected test must not accept its neighbour → existing test "scopes per test case".
5. An agent that never fails by itself would now hang a `failure()` test instead of ending as `timeout` → the test runner's own timeout reports it; tests of hanging agents use `expireAfter`.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `injectedDeadlines` | modified | signature unchanged, `injectedDeadlines(_file: string, source: string): number[]`; also returns lines of numeric deadlines passed to a helper of the same file | no |
| `listItems` | new | `listItems(tokens: readonly Token[], open: number): (Token \| undefined)[]`, private to `determinism-scan.ts` | no |
| `deadlineHelpers` | new | `deadlineHelpers(tokens: readonly Token[]): Map<string, number>`, private | no |
| `helperDeadlines` | new | `helperDeadlines(source: string): number[]`, private | no |
| `failure` (test helper in `acp-probe.test.ts`) | modified | `failure(scenario: Record<string, unknown>)`, without `timeoutMs` | no |
| `DEADLINE_ALLOWED` | modified | shape unchanged; four entries added | no |

---

## Task 1: Guard deadlines passed through a helper — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Modify: `tests/repo/determinism-scan.ts`, `tests/repo/test-determinism.test.ts`, `tests/repo/deadline-allow-list.ts`, `tests/repo/timeout-baseline.json`, `packages/model-pools/tests/adapters/acp-probe/acp-probe.test.ts`, `packages/decider-system-one/tests/server/system-one-client.test.ts` (Step 9)

- [ ] **Step 1: Commit the existing code**, only the five files above, as `fix(model-pools): probe failure tests never race a real deadline (#292)`. The later steps swap files, and a commit keeps the new versions safe.
- [ ] **Step 2: Extend the arrow helper test.** In "flags an arrow helper with a default deadline", the call becomes `failure(() => reply(a, b), 30)`; expected finding stays `[3]`.
- [ ] **Step 3: Complete the scan header.** The R6 entry in `determinism-scan.ts` also names these limits: a parameter not named `timeoutMs`, a comparison inside an argument, and that only the text `ManualTimers` is looked for. Commit Steps 2 and 3 as `test(repo): state the limits of the helper deadline guard`.
- [ ] **Step 4: See the unit tests fail on the old scan.** `git show 3c5fae25:tests/repo/determinism-scan.ts > tests/repo/determinism-scan.ts`, then `bun test tests/repo/test-determinism.test.ts -t "through a helper"`. Expected: the two "flags" tests fail, two pass. Restore with `git checkout HEAD -- tests/repo/determinism-scan.ts` and run again. Expected: 4 pass.
- [ ] **Step 5: See R6 refuse the old probe tests.** `git show 3c5fae25:packages/model-pools/tests/adapters/acp-probe/acp-probe.test.ts > packages/model-pools/tests/adapters/acp-probe/acp-probe.test.ts`, then `bun test tests/repo/test-determinism.test.ts -t R6`. Expected: FAIL naming the five `failure(…)` lines. Restore with `git checkout HEAD -- packages/model-pools/tests/adapters/acp-probe/acp-probe.test.ts`.
- [ ] **Step 6: Check the lists.** `bun test tests/repo/test-determinism.test.ts`. Expected: all pass, so no entry is missing or stale.
- [ ] **Step 7: Late garbage.** Add `await Bun.sleep(1000);` before the garbage write in `packages/model-pools/tests/fixtures/fake-acp-agent.ts` (temporary), run `bun test packages/model-pools/tests/adapters/acp-probe/acp-probe.test.ts -t garbage`. Expected: 1 pass. Restore with `git checkout HEAD -- packages/model-pools/tests/fixtures/fake-acp-agent.ts`.
- [ ] **Step 8: Full check.** `task lint`, then `task test`. Expected: both exit 0 and `git status` shows no leftover change. `tests/repo/hook-env.test.ts` has failed once with "the web build … is not current", cause unknown: if it does again, record it in `apply.md`, run `task build:web` and repeat; do not change that test here.
- [ ] **Step 9: Late response armed after the deadline** (added after the final review, approved by the user). In `system-one-client.test.ts`, test "body arriving after the timeout is cancelled by a transport that ignores the signal":
  - RED: add a temporary `Bun.sleepSync(80);` right after the `setup(() => late, 20)` line and run `bun test packages/decider-system-one/tests/server/system-one-client.test.ts -t "arriving after the timeout"`. Expected: FAIL, `timeout` expected, `unavailable` received.
  - Fix: `late` becomes a function, `const late = () => new Promise<Response>((resolve) => setTimeout(() => resolve(new Response(lateBody)), 60));`, passed as `setup(late, 20)`. The values 60 and 20 stay.
  - GREEN with the temporary sleep still there: 1 pass. Remove the sleep.
  - In `deadline-allow-list.ts`, the entry's `line` becomes `const { decider } = setup(late, 20);` and its reason says that the response timer is armed after the deadline and is longer, so the deadline always fires first, and that no process is started.
  - Run both test files, then `task lint` and `task test`. Expected: all exit 0. Commit as `fix(decider): arm the late response after the deadline in its timeout test`.

---

## Scenario → test

In `tests/repo/test-determinism.test.ts` unless another file is named; unchanged unless marked new.

- New meaning-carrying timer is refused → `meaningTimers` unit tests + R1
- Write then exec is refused → `writeThenExec` unit tests + R3
- Own web build in a test is refused → `ownWebBuilds` unit tests + R7
- Freed port is refused → `freedPortCalls` unit tests + R2
- Unexplained timeout raise is refused → `timeoutOverrides` "flags a 20000 ms timeout without a reason" + R4
- Stale baseline entry is refused → `reconcile` "names a stale entry" + R4
- Fixture modes run at the default timeout → R4, its `fixture-modes.test.ts` assertion
- Wall-clock deadline in a timeout test is refused → `injectedDeadlines` "flags a numeric deadline with a timeout assertion" + R6
- Injected deadline is accepted → `injectedDeadlines` "accepts an injected ManualTimers"
- Deadline through a helper is refused → new: "flags the deadline whatever outcome the test asserts", "flags an arrow helper with a default deadline" + R6 (Task 1 Step 5)
- Deadline through a helper is accepted with manual timers → new: "accepts a test case that injects ManualTimers"
- Timeout-only test is allowed with a reason → R6 with `DEADLINE_ALLOWED` + `reconcile` "names a stale entry"
- Nested task that may rebuild is refused → `nestedWebBuilds` "flags a nested task that builds the web app" + R7
- Stale build stops the nested task → `tests/repo/prepared-build.test.ts` "a stale build is refused without running the task"
- Timer in a test helper outside the usual folders is refused → `meaningTimers` + R1, whose patterns cover `packages/*/tests/**/*.ts`
- Guard pattern without files is refused → `tests/repo/helpers.test.ts` "rejects when one pattern matches nothing"
