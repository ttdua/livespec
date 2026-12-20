## MODIFIED Requirements

### Requirement: Test determinism guards
`tests/repo/test-determinism.test.ts` SHALL fail `bun run test`, naming each offending file, on the known patterns of each flaky class: a timer outside its reasoned allow-list in fake, seed, fixture or test support code; a call to a stopped server's address; a write then exec of a file; a test timeout over 5000 ms with neither a `// timeout:` reason comment nor an entry in `tests/repo/timeout-baseline.json`; a bare `waitForTimeout`; and a test case that passes a numeric `timeoutMs` and asserts a timeout outcome without injecting `ManualTimers`, outside its reasoned allow-list. A stale allow-list or baseline entry MUST also fail it.

#### Scenario: New meaning-carrying timer is refused
- **WHEN** a fake under `packages/session-pool/src/testing/` ends a turn with `setTimeout`
- **THEN** `bun run test` fails and names that file

#### Scenario: Write then exec is refused
- **WHEN** a test writes a script, sets mode `0o755` on it and spawns it
- **THEN** `bun run test` fails and names that test file

#### Scenario: Freed port is refused
- **WHEN** a test stops a `Bun.serve` server and then fetches its URL
- **THEN** `bun run test` fails and names that test file

#### Scenario: Unexplained timeout raise is refused
- **WHEN** a new test passes a 20000 ms timeout without a `// timeout:` comment
- **THEN** `bun run test` fails and names that test file

#### Scenario: Stale baseline entry is refused
- **WHEN** an override listed in `tests/repo/timeout-baseline.json` is removed from its test
- **THEN** `bun run test` fails and names the stale entry

#### Scenario: Fixture modes run at the default timeout
- **WHEN** the guard scans `tests/web/dev-fixture/fixture-modes.test.ts`
- **THEN** it finds no timeout override and no baseline entry for that file

#### Scenario: Wall-clock deadline in a timeout test is refused
- **WHEN** a test in `packages/model-pools/src/adapters/acp-probe/acp-probe.test.ts` passes `timeoutMs: 200` to the probe, asserts the code `timeout` and injects no `ManualTimers`
- **THEN** `bun run test` fails and names that test file

#### Scenario: Injected deadline is accepted
- **WHEN** a test passes `timeoutMs: 200`, asserts the code `timeout` and gives the adapter a `ManualTimers` in the same test case
- **THEN** the guard accepts it

#### Scenario: Timeout-only test is allowed with a reason
- **WHEN** a test passes a small numeric `timeoutMs`, asserts only the timeout result and observes no process start-up side effect, and the allow-list names that line with that reason
- **THEN** the guard accepts it, and removing that test makes the entry stale and fails `bun run test`
