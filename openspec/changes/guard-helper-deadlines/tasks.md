## 1. Guard deadlines passed through a helper

Blocked by: none

- [x] 1.1 Unit tests of the scan cover a helper deadline with a non-timeout and a timeout assertion, an arrow helper, an injected `ManualTimers`, an argument with commas of its own, and numbers that are not a deadline; the tests that expect a finding fail with the scan from the base commit
- [x] 1.2 `injectedDeadlines` finds a numeric deadline passed to a `timeoutMs` parameter of a helper in the same file, and the header of `determinism-scan.ts` states what it still does not see
- [x] 1.3 `failure()` in `acp-probe.test.ts` injects `ManualTimers` and takes no deadline; "agent that exits after initialize" drops its wall-clock bound
- [x] 1.4 The allow-list covers the five System One client lines with four entries, a reason each, and the stale entry leaves `timeout-baseline.json`
- [x] 1.5 R6 fails on the `acp-probe.test.ts` from the base commit and passes on the new one; the garbage test passes when the fake agent writes its line 1 s late
- [x] 1.6 `task lint` and `task test` pass
- [x] 1.7 The late response of "body arriving after the timeout is cancelled by a transport that ignores the signal" is armed after the client's deadline, and its allow-list entry says so
