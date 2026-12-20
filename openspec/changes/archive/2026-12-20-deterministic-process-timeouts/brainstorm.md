## Design Summary

Tests of the three process adapters (the ACP agent probe in `model-pools`, the MCP SDK probe in `mcp-library`, the verify command runner in `repo-git`) pass a small real-time deadline (200 to 1500 ms) into the code under test, then assert a side effect that exists only once the spawned process has finished starting (its pid recorded, a grandchild pid written). Under host load, process start-up takes longer than the deadline: the adapter kills the process before it records anything, and the test fails with "no pid recorded" (issue #256). The `timeout` outcome itself is deterministic; the race is between the deadline and the start-up side effect. Flaky class: time.

The change makes the deadline an explicit input. Each adapter takes its timers from a shared `Timers` port; production keeps the runtime's own timers, so behaviour does not change. Tests give the adapter a manual timer, wait until the start-up side effect is observable, then expire the deadline themselves. The assertions then hold under any load.

A new guard in `tests/repo/test-determinism.test.ts` refuses the pattern from coming back: an adapter test that passes a numeric deadline and asserts a timeout outcome must inject the manual timer, unless a reasoned allow-list entry covers a test that asserts only the timeout result.

Living requirements involved:

- `model-pools` / **Check outcome**: scenarios "Agent that never answers" and "Agent that hangs after the session is opened" name a 200 ms timeout. They are **altered**: the deadline expires after the agent has started, with no wall-clock value. The requirement text (finish within the timeout, kill on timeout) is unchanged.
- `mcp-library` / **Start check**: scenario "Server that never answers" names 1500 ms. **Altered** the same way.
- `verify-runner` / **Verify process termination**: scenario "Descendants are stopped on timeout" states "resolves within one second of the timeout". **Altered**: the deadline expires after the descendants have started; the "resolves within one second" bound is kept, measured from the deadline expiring.
- `domain-contracts` / **Contracts package**, **Port contract suites**: **altered** to add the `Timers` port to the `system` and `fakes` entries and its contract suite to the list of suites run against fakes. A new requirement **Timers port** is added beside **Clock port**.
- `test-determinism` / **Test determinism guards**: **altered** to add the deadline-injection pattern to the guarded list, with its scenarios.
- `test-determinism` / **Tests wait on observable signals**: unchanged; the reworked tests follow it (they wait on the recorded pid, not on elapsed time).

## Alternatives Considered

### Alternative A: Local timer option per adapter
- **Approach**: each adapter declares its own `timers` option type and its own test fake.
- **Pros**: no new public port; each package stays self-contained.
- **Cons**: three new copies of the same shape plus the existing local `Timers` in the web daemon, so four definitions and three fakes to keep in step; the guard has no single seam to check for.
- **Why not chosen**: duplication grows with every new adapter that has a deadline; the repository already has the precedent of shared time ports (`Clock`) in `@livespec/contracts`.

### Alternative B: Narrow `Deadline` port
- **Approach**: a port that only starts a deadline and reports its expiry (start, expired, cancel), matching the three adapters' use exactly.
- **Pros**: smallest surface for the adapters.
- **Cons**: the web daemon needs general timers for other work and keeps its own `Timers`, so two time abstractions coexist beside `Clock`.
- **Why not chosen**: a second abstraction for the same concern costs more over the code's life than the slightly wider `Timers` shape.

### Alternative C: Wait for start-up before arming the real deadline
- **Approach**: keep real timers, but start the deadline only after the process signals it has started, or raise the test deadlines.
- **Pros**: no new port.
- **Cons**: changes production semantics (start-up time would no longer count toward the timeout, which the **Check outcome** requirement includes); raising deadlines is explicitly ruled out by the issue and by the flaky-test rule.
- **Why not chosen**: it alters behaviour users rely on, or only hides the race.

## Agreed Approach

A shared `Timers` port in `@livespec/contracts` (system adapter, manual fake and a contract suite, following the `Clock` precedent), injected into all three adapters with the system timers as default; the six affected tests drive the deadline through the manual fake after the start-up side effect is observable; the web daemon reuses the shared port instead of its local copy; a new guard refuses the pattern. It won over A and B because it gives one seam and one fake for the whole repository, and over C because it leaves production behaviour untouched.

## Key Decisions

- Scope: the whole pattern in this change (three adapters, six tests, the guard), not `acp-probe` alone with debt (chosen by the user).
- Seam: a shared port in `@livespec/contracts`, not per-adapter options (chosen by the user).
- Production behaviour is unchanged: default timers are the runtime's, and start-up time still counts toward the timeout.
- Spec scenarios lose their wall-clock deadlines; they describe a deadline that expires after the process has started.
- The guard allows, through a reasoned allow-list, tests that use a small real deadline but assert only the timeout result (for example the git runner and forge HTTP tests), since they do not race a start-up side effect.
- Acceptance: each reworked test passes 50 runs in a row alongside a parallel full `bun test`; reintroducing a bare numeric deadline with a pid assertion fails the guard; no deadline is raised as the fix.
