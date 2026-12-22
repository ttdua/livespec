## MODIFIED Requirements

### Requirement: Negative checks use a named quiet window
An e2e test or journey that checks that nothing more happens SHALL wait through the shared helper `quietFor(page, ms, reason)` in `tests/e2e/support/`, which states what the window proves. Outside that helper, `waitForTimeout` MUST NOT appear under `tests/e2e/` or `tests/journeys/`.

#### Scenario: Bare wait is refused
- **WHEN** a test file under `tests/e2e/` calls `page.waitForTimeout(1500)` directly
- **THEN** `task test:unit` fails and names that file

#### Scenario: The helper may wait
- **WHEN** `tests/e2e/support/` defines `quietFor` with a `waitForTimeout` call inside it
- **THEN** the guard accepts it

### Requirement: Test determinism guards
`tests/repo/test-determinism.test.ts` SHALL fail `task test:unit`, naming each offending file, on the known patterns of each flaky class: a timer outside its reasoned allow-list in fake, seed, fixture or test support code; a call to a stopped server's address; a write then exec of a file; a test timeout over 5000 ms with neither a `// timeout:` reason comment nor an entry in `tests/repo/timeout-baseline.json`; a bare `waitForTimeout`; a test that spawns its own web app build instead of using the build `task test:unit` prepares (concurrent builds collide on Vite's build lock when test files run in parallel workers); and a test case that passes a numeric `timeoutMs` and asserts a timeout outcome without injecting `ManualTimers`, outside its reasoned allow-list. A stale allow-list or baseline entry MUST also fail it.

#### Scenario: New meaning-carrying timer is refused
- **WHEN** a fake under `packages/session-pool/src/testing/` ends a turn with `setTimeout`
- **THEN** `task test:unit` fails and names that file

#### Scenario: Write then exec is refused
- **WHEN** a test writes a script, sets mode `0o755` on it and spawns it
- **THEN** `task test:unit` fails and names that test file

#### Scenario: Own web build in a test is refused
- **WHEN** a test file under `tests/` spawns `bun run --filter @livespec/web build` or `vite build`
- **THEN** `task test:unit` fails and names that test file

#### Scenario: Freed port is refused
- **WHEN** a test stops a `Bun.serve` server and then fetches its URL
- **THEN** `task test:unit` fails and names that test file

#### Scenario: Unexplained timeout raise is refused
- **WHEN** a new test passes a 20000 ms timeout without a `// timeout:` comment
- **THEN** `task test:unit` fails and names that test file

#### Scenario: Stale baseline entry is refused
- **WHEN** an override listed in `tests/repo/timeout-baseline.json` is removed from its test
- **THEN** `task test:unit` fails and names the stale entry

#### Scenario: Fixture modes run at the default timeout
- **WHEN** the guard scans `tests/web/dev-fixture/fixture-modes.test.ts`
- **THEN** it finds no timeout override and no baseline entry for that file

#### Scenario: Wall-clock deadline in a timeout test is refused
- **WHEN** a test in `packages/model-pools/src/adapters/acp-probe/acp-probe.test.ts` passes `timeoutMs: 200` to the probe, asserts the code `timeout` and injects no `ManualTimers`
- **THEN** `task test:unit` fails and names that test file

#### Scenario: Injected deadline is accepted
- **WHEN** a test passes `timeoutMs: 200`, asserts the code `timeout` and gives the adapter a `ManualTimers` in the same test case
- **THEN** the guard accepts it

#### Scenario: Timeout-only test is allowed with a reason
- **WHEN** a test passes a small numeric `timeoutMs`, asserts only the timeout result and observes no process start-up side effect, and the allow-list names that line with that reason
- **THEN** the guard accepts it, and removing that test makes the entry stale and fails `task test:unit`
