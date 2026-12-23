## Why

The test "garbage on stdout is a protocol error" failed under load because it gave the ACP probe a real 500 ms deadline through a test helper (issue #292). The determinism guard exists to stop this class of flaky test, but it reads only a `timeoutMs` written inside the test case, and only when the test asserts a timeout. Closing that gap keeps the same mistake from coming back in any test file, and the spec has to say so because it lists the refused patterns one by one.

## What Changes

**Deadline guard**
- From: a test case is refused when it passes a numeric `timeoutMs` and asserts a timeout outcome without injecting `ManualTimers`.
- To: a test case is also refused when it passes a numeric literal for a parameter named `timeoutMs` of a helper declared in the same test file, whatever outcome it asserts. `ManualTimers` in the test case or a reasoned allow-list entry still accepts it.
- Reason: a loaded host can expire such a deadline before the process under test has started, which turns any asserted outcome into `timeout`.
- Impact: test code only, non-breaking.

**Probe failure tests**
- From: five tests in `acp-probe.test.ts` pass real deadlines of 500 ms to 10 s through `failure()`.
- To: `failure()` injects `ManualTimers`, whose deadline never fires.
- Reason: these agents fail by themselves, so no deadline is needed.
- Impact: "agent that exits after initialize" no longer checks that the probe returned within 2 s of wall-clock time.

**Late response test of the System One client**
- From: "body arriving after the timeout is cancelled by a transport that ignores the signal" arms its 60 ms response timer before the client arms its 20 ms deadline.
- To: the response timer is armed when the client sends the request, after the deadline is armed.
- Reason: a host that stalls for more than 40 ms between the two let the response arrive first, and the test got `unavailable`. The final review of this change found it, and the user added it to the scope.
- Impact: test code only.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `test-determinism`: **Test determinism guards** also refuses a numeric deadline passed through a helper of the same test file, with two new scenarios. No scenario is dropped.

## Impact

- Tests: `packages/model-pools/tests/adapters/acp-probe/acp-probe.test.ts`, `packages/decider-system-one/tests/server/system-one-client.test.ts` (one test).
- Guard: `tests/repo/determinism-scan.ts`, `tests/repo/test-determinism.test.ts`, `tests/repo/deadline-allow-list.ts` (four entries for the System One client tests), `tests/repo/timeout-baseline.json` (one entry that became stale).
- Production code, public API, dependencies and schema: none.
