## 1. Timers port in contracts

Blocked by: none

- [x] 1.1 Write `describeTimersContract` in the `testing` entry (runs once, cleared never runs, clearing `undefined` or a spent handle is a no-op) and run it against `systemTimers` and `ManualTimers`; tests fail first
- [x] 1.2 Add the `Timers` port and opaque `TimerHandle` under `ports/`, export them from the root entry
- [x] 1.3 Add `systemTimers` to the `system` entry, the only place converting runtime handles
- [x] 1.4 Add `ManualTimers` to the `fakes` entry with its own tests (pending count, run pending in arming order, returns count run)
- [x] 1.5 Update the contracts entry/guard tests that list ports, fakes or system exports so `Timers` is covered

## 2. Web daemon on the shared port

Blocked by: 1

- [x] 2.1 Point `apps/web/src/lib/server/daemon` (`daemon.ts`, `stream-heartbeat.ts`) and `tests/web` helpers at `Timers` / `systemTimers` from `@livespec/contracts`
- [x] 2.2 Delete `apps/web/src/lib/server/daemon/timers.ts`; heartbeat and daemon tests pass unchanged

## 3. ACP probe deadline through Timers

Blocked by: 1

- [x] 3.1 Rework "agent that never answers", "agent that spawned a grandchild leaves no process behind" and "agent that hangs after the session is opened" to inject `ManualTimers`, wait for the recorded pid (and the recorded `session/set_config_option` for the hang test) plus one pending timer, fire it, then assert `timeout` and dead pids; tests fail first
- [x] 3.2 Add the optional `timers` option to `createAcpProbe` (default `systemTimers`) and arm the check deadline through it
- [x] 3.3 Run the three tests with `--rerun-each 50` alongside a parallel `bun test`; 50/50 pass

## 4. MCP SDK probe deadline through Timers

Blocked by: 1

- [x] 4.1 Rework "Server that never answers" to inject `ManualTimers`, wait for `silent.pid` plus one pending timer, fire it, then assert `timeout` and a dead pid; test fails first
- [x] 4.2 Add the optional `timers` option to `sdkMcpProbe` (factory level, default `systemTimers`) and arm the `run` deadline through it; `closeWithin` stays on real timers
- [x] 4.3 Run the test with `--rerun-each 50` alongside a parallel `bun test`; 50/50 pass

## 5. Verify runner deadline through Timers

Blocked by: 1

- [x] 5.1 Rework "Descendants are stopped on timeout" and "a process ignoring TERM is killed and the pipe abandoned" to inject `ManualTimers`, wait for the pid files plus one pending timer, fire it, then assert `cannot-run`/`timeout`, resolution within 1000 ms of the fire call (descendants test) and dead pids; tests fail first
- [x] 5.2 Add the optional `timers` option to `BunVerify` (default `systemTimers`) and arm the run timeout through it; the kill grace stays on real timers
- [x] 5.3 Run both tests with `--rerun-each 50` alongside a parallel `bun test`; 50/50 pass

## 6. Guard R6 for injected deadlines

Blocked by: 3, 4, 5

- [ ] 6.1 Write unit tests for the R6 scan in `tests/repo/test-determinism.test.ts` (flags `timeoutMs: 200` plus a `timeout` assertion without `ManualTimers`; accepts the same test case with `ManualTimers`; scopes per test case, not per file; ignores comments and strings); tests fail first
- [ ] 6.2 Implement the scan in `tests/repo/determinism-scan.ts` and the repository check over package test files, reconciled against a reasoned allow-list with stale entries failing
- [ ] 6.3 Fill the allow-list with the remaining timeout-only tests, each with a reason stating it observes no start-up side effect
- [ ] 6.4 Mutation check: reintroduce a bare `timeoutMs: 200` with a pid assertion in `acp-probe.test.ts`, confirm R6 fails and names the file, then revert
- [ ] 6.5 Run `bun run check`; all steps pass
