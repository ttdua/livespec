## Design Summary

The test "garbage on stdout is a protocol error" (issue #292) gave the ACP probe a real 500 ms deadline through a test helper, `failure(scenario, timeoutMs)`. On a loaded host the deadline passed before the fake agent had written its garbage line, so the check ended as `timeout` instead of `protocol-error`. This was reproduced by delaying that line by 1 s. Flaky class: time.

The guard against wall-clock deadlines missed the test for two reasons: the deadline went through a helper parameter, and the test asserts an outcome other than a timeout. The change closes both gaps for helpers: a numeric deadline passed to a helper declared in the same test file is refused, whatever the test asserts, unless the test case injects `ManualTimers` or the allow-list names the line with a reason.

Living requirements involved:

- `test-determinism` / **Test determinism guards**: **altered**. Today it refuses only a test case that passes a numeric `timeoutMs` and asserts a timeout outcome. It gains the helper case and its scenarios.
- `test-determinism` / **Tests wait on observable signals**: unchanged.
- `model-pools` / **Check outcome**: unchanged. The production probe is not touched.

## Alternatives Considered

### Alternative A: Refuse every numeric deadline in a test
- **Approach**: also refuse a `timeoutMs: <number>` written directly in a test case that asserts no timeout.
- **Pros**: one simple rule with no gap between the direct and the helper form.
- **Cons**: many tests pass a generous deadline, or a number that is only data (decider entries, fake probes), so the allow-list would grow with entries that explain nothing.
- **Why not chosen**: the noise would hide the entries that matter. The direct form without a timeout assertion stays a documented limit.

### Alternative B: Refuse only short helper deadlines
- **Approach**: apply the rule below a threshold, as the word "short" in the issue suggests.
- **Pros**: fewer findings.
- **Cons**: the threshold would be a guess about how slow a loaded host can be, which is the assumption that caused this bug.
- **Why not chosen**: with `ManualTimers` available, a test needs no real deadline of any length.

### Alternative C: Fix the test and leave the spec as it is
- **Approach**: extend the guard without a spec change.
- **Pros**: quickest.
- **Cons**: the requirement lists the refused patterns one by one, so the guard would refuse more than the spec says.
- **Why not chosen**: the user chose to update the spec in the same PR.

## Agreed Approach

Refuse a numeric deadline passed through a same-file helper, at any length and for any asserted outcome, and state this in the living spec. The affected probe tests inject `ManualTimers`, so their deadline never fires. This wins over A because it adds four reasoned allow-list entries instead of many, over B because it needs no guessed threshold, and over C because spec and guard stay in step.

## Key Decisions

- The spec change ships in the same PR as the fix for #292, on branch `bug/issue-292` (chosen by the user).
- The code was written and tested before this change was opened. The remaining artifacts describe it as it is; apply checks it against the spec instead of writing it again.
- All five callers of `failure()` lose their real deadline, not only the garbage test.
- "Agent that exits after initialize" loses its check that the probe returned within 2 s of wall-clock time: it was the same flaky class. It still checks `protocol-error` and that the process is gone.
- Five lines of the System One client tests (four entries) are allowed with a reason, since they start no process.
- No timeout is raised, no retry is added, and production code does not change.

## Open Questions

None for this change. Outside its scope: guards R8, R9 and R10 are also missing from the `test-determinism` spec, tracked in #290. `tests/repo/hook-env.test.ts` failed once because the web build was reported as not current; that was a source file swapped during the build in this worktree, not a defect of the test.
