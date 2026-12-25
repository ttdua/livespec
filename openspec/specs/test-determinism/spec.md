# test-determinism Specification

## Purpose

Defines the repository rules that keep tests deterministic: test fakes, seeds and fixtures that decide nothing through timers, tests that wait on signals the code under test sets instead of elapsed time, negative checks through one named quiet window, and the guards in `tests/repo/test-determinism.test.ts` that fail `task test:unit` on the known patterns of each flaky class (time as a hidden input, unobservable readiness, shared OS resources).

## Requirements

### Requirement: Fakes, seeds and fixtures carry no meaning in timers
Test fakes, dev fixture seeds and test support code SHALL drive every behaviour a test relies on from an explicit event: a call, a control message, a named request or an explicit clock move. A timer, interval or sleep there MUST NOT decide an outcome; it MAY only pace a bounded wait for a condition or an external process. A paused fixture clone SHALL resume only on `releaseClone` or a cancel, and the fixture clone behaviour `hold-at:<n>:<ms>` SHALL no longer be accepted.

#### Scenario: Seeded rows keep their order
- **WHEN** the dev fixture seeds two projects back to back, and seeds the board `ordering` scenario
- **THEN** the projects list in seed order, and the board rows order as the `ui-board` requirement Board row order states, with no seed step waiting for elapsed time

#### Scenario: A paused clone resumes on release only
- **WHEN** a test pauses a fixture clone with `pause-at:40` and does not release it
- **THEN** the clone stays paused until `releaseClone` or a cancel, whatever time passes

#### Scenario: Timed hold is refused
- **WHEN** a test seeds the fixture clone behaviour `hold-at:40:3000`
- **THEN** the seed is refused as an invalid behaviour

### Requirement: Tests wait on observable signals
A test SHALL wait for readiness by observing a signal the code under test sets (a DOM marker, a rendered element, a recorded request or a returned value) and MUST NOT guess readiness from elapsed time. As a review convention, not a guard, a test SHALL NOT retry its own action until it lands. E2E tests SHALL wait on the existing `<html data-hydrated>` marker before calling remote functions, and on `<html data-shortcuts-scope>` before pressing a dialog shortcut.

#### Scenario: Shortcut test presses once
- **WHEN** an e2e test opens two dialogs that each bind `r`, waits until `<html data-shortcuts-scope>` names the top dialog's scope, and presses `r` once, with no retry
- **THEN** only the top dialog's binding runs

### Requirement: Negative checks use a named quiet window
An e2e test or journey that checks that nothing more happens SHALL wait through the shared helper `quietFor(ms, reason)` in `tests/e2e/support/`, which states what the window proves. Outside that helper, `waitForTimeout` MUST NOT appear under `tests/e2e/` or `tests/journeys/`, and `setTimeout` and `Bun.sleep` MUST NOT appear there outside `support/`.

#### Scenario: Bare wait is refused
- **WHEN** a test file under `tests/e2e/` calls `Bun.sleep(1500)` directly
- **THEN** `task test:unit` fails and names that file

#### Scenario: The helper may wait
- **WHEN** `tests/e2e/support/` defines `quietFor` with a timer inside it
- **THEN** the guard accepts it

### Requirement: Test determinism guards
`tests/repo/test-determinism.test.ts` SHALL fail `task test:unit`, naming each offending file, on the known patterns of each flaky class: a timer outside its reasoned allow-list in fake, seed, fixture or test support code, which for packages is every TypeScript file other than `*.test.ts` under `packages/*/tests/` and `packages/adapter-bun/test/`; a call to a stopped server's address; a write then exec of a file; a test timeout over 5000 ms with neither a `// timeout:` reason comment nor an entry in `tests/repo/timeout-baseline.json`; a bare `waitForTimeout`, `setTimeout` or `Bun.sleep` in an e2e test or journey; a journey that calls `navigate` or `reload` outside the `openPage` helper of `e2e/pending.ts`, which waits for the page to hydrate and show no pending placeholder; a browser test or its support code that awaits a check named `ready` after a navigation in the same function, outside a closed inner block, without waiting for the page to hydrate; a test that spawns its own web app build instead of using the build `task test:unit` prepares (concurrent builds collide on Vite's build lock when test files run in parallel workers); a test that spawns, with a literal argument list, a task which builds the web app without first checking that the prepared build is current; and a test case that, without injecting `ManualTimers` and outside its reasoned allow-list, passes a numeric `timeoutMs` and asserts a timeout outcome, or passes a numeric literal for a parameter named `timeoutMs` of a helper declared in the same test file, whatever outcome it asserts. A stale allow-list or baseline entry MUST also fail it, and so MUST a path pattern of a guard that matches no file.

#### Scenario: New meaning-carrying timer is refused
- **WHEN** a fake under `packages/session-pool/tests/testing/` ends a turn with `setTimeout`
- **THEN** `task test:unit` fails and names that file

#### Scenario: Navigation outside openPage is refused
- **WHEN** a journey calls `screen.navigate` itself instead of `openPage`, or calls `screen.reload`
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
- **WHEN** a test in `packages/model-pools/tests/adapters/acp-probe/acp-probe.test.ts` passes `timeoutMs: 200` to the probe, asserts the code `timeout` and injects no `ManualTimers`
- **THEN** `task test:unit` fails and names that test file

#### Scenario: Injected deadline is accepted
- **WHEN** a test passes `timeoutMs: 200`, asserts the code `timeout` and gives the adapter a `ManualTimers` in the same test case
- **THEN** the guard accepts it

#### Scenario: Deadline through a helper is refused
- **WHEN** a test file declares `failure(scenario, timeoutMs)`, and a test case in it calls `failure({ mode: "garbage-stdout" }, 500)`, asserts the code `protocol-error` and injects no `ManualTimers`
- **THEN** `task test:unit` fails and names that test file

#### Scenario: Deadline through a helper is accepted with manual timers
- **WHEN** a test case passes a numeric deadline to such a helper and injects a `ManualTimers` in the same test case
- **THEN** the guard accepts it

#### Scenario: Timeout-only test is allowed with a reason
- **WHEN** a test passes a small numeric `timeoutMs`, asserts only the timeout result and observes no process start-up side effect, and the allow-list names that line with that reason
- **THEN** the guard accepts it, and removing that test makes the entry stale and fails `task test:unit`

#### Scenario: Nested task that may rebuild is refused
- **WHEN** a test file under `tests/` spawns `task test:unit` and does not call the prepared-build check
- **THEN** `task test:unit` fails and names that test file

#### Scenario: Stale build stops the nested task
- **WHEN** the prepared-build check runs in a project whose `build:web` task is out of date
- **THEN** it throws an error that says to run `task build:web` first and does not run the task

#### Scenario: Timer in a test helper outside the usual folders is refused
- **WHEN** a helper `packages/<name>/tests/server/test-support.ts` calls `setTimeout` and has no allow-list entry
- **THEN** `task test:unit` fails and names that file

#### Scenario: Guard pattern without files is refused
- **WHEN** a path pattern in `tests/repo/test-determinism.test.ts` matches no file
- **THEN** `task test:unit` fails and names the pattern

#### Scenario: Readiness check before hydration is refused
- **WHEN** a helper under `tests/e2e/support/` calls `screen.navigate` and then awaits the caller's `ready` check without `whenHydrated` or `whenLoaded` between them
- **THEN** `task test:unit` fails and names that file
