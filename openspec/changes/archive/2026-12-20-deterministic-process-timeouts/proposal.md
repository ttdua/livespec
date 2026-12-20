## Why

Tests of the ACP probe, the MCP SDK probe and the verify runner pass a small real-time deadline into the adapter, then assert a pid the spawned process records once it has started. Under host load start-up outlasts the deadline, the process is killed before it records anything, and the test fails (issue #256). The existing determinism guards miss a deadline passed as an argument. Making the deadline an injected input removes the race for all six tests and lets a guard keep it out, without changing production behaviour.

## What Changes

**Deadline source of the process adapters**
- From: `createAcpProbe`, `sdkMcpProbe` and `BunVerify` arm their deadline with the global `setTimeout`.
- To: each takes an optional `Timers` (default `systemTimers`) and arms its deadline through it.
- Reason: tests can expire the deadline after the start-up side effect is observable.
- Impact: non-breaking; the option is additive and the default keeps today's behaviour.

**Shared `Timers` port**
- Add a `Timers` port (`setTimeout`, `clearTimeout`) to `@livespec/contracts`, with `systemTimers` in the `system` entry, a manual fake in the `fakes` entry that fires pending timers only when told, and a contract suite in the `testing` entry.
- The web daemon's local `Timers` (`apps/web/src/lib/server/daemon/timers.ts`) is replaced by the shared port.

**Timeout scenarios**
- From: scenarios name wall-clock deadlines (200 ms, 1500 ms) or "its timeout elapses".
- To: the deadline expires after the process has started (its pid recorded).
- Reason: the wall-clock value was the source of the race, not part of the behaviour.
- Impact: spec wording only; the required outcomes are unchanged.

**Determinism guard**
- Add a guard to `tests/repo/test-determinism.test.ts`: an adapter test that passes a numeric deadline and asserts a timeout outcome must inject the manual timers, unless a reasoned allow-list entry covers it.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities

- `domain-contracts`: the contracts package gains the `Timers` port and the `ManualTimers` fake (new requirements **Timers port** and **Manual timers fake**); **Contracts package** and **Port contract suites** list it, and the suite subjects supply a way to bring an armed timer due.
- `model-pools`: **Check outcome** scenarios "Agent that never answers" and "Agent that hangs after the session is opened" drop the 200 ms deadline.
- `mcp-library`: **Start check** scenario "Server that never answers" drops the 1500 ms deadline.
- `verify-runner`: **Verify process termination** scenario "Descendants are stopped on timeout" expires the deadline after the descendants have started; a scenario "A process ignoring TERM is stopped on timeout" is added to cover the second reworked test, which had no scenario.
- `test-determinism`: **Test determinism guards** adds the deadline-injection pattern.

## Impact

- Code: `packages/contracts` (new port, system adapter, fake, contract suite), `packages/model-pools/src/adapters/acp-probe`, `packages/mcp-library/src/adapters/sdk-probe.ts`, `packages/repo-git/src/verify/bun-verify.ts`, `apps/web/src/lib/server/daemon` (switch to the shared port).
- Tests: `acp-probe.test.ts` (three tests), `sdk-probe.test.ts` (one), `bun-verify.contract.test.ts` (two), `tests/repo/test-determinism.test.ts` and its scan helpers and allow-list.
- Public API: additive optional `timers` option on three adapter factories/constructors; new exports from `@livespec/contracts`. No dependency, schema or CLI change.
