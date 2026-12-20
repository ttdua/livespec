## Context

Three adapters spawn a process and race its work against a deadline armed with the global `setTimeout`:

- `createAcpProbe` (`packages/model-pools/src/adapters/acp-probe/index.ts`) arms `timeoutMs` right after `startAgentProcess` returns;
- `run` in `sdkMcpProbe` (`packages/mcp-library/src/adapters/sdk-probe.ts`) arms `timeoutMs` beside `client.connect`;
- `BunVerify.#supervise` (`packages/repo-git/src/verify/bun-verify.ts`) arms `req.timeoutMs` after `spawnShell`.

Their tests pass 200 to 1500 ms and then read a pid the child writes once it has started. Under load the deadline fires first, the child dies before writing, and the read fails. The timeout outcome is right; the observation is missing.

Existing time seams: `Clock` / `systemClock` / `ManualClock` in `@livespec/contracts`; a local `Timers { setTimeout, clearTimeout }` in `apps/web/src/lib/server/daemon/timers.ts` (used by the stream heartbeat and its tests through `trackTimers`); `PoolTimers.after` in `session-pool` and a `schedule` callback in the `repo-git` verify runner. `@livespec/contracts` has no dependencies, and only `system/` may call runtime APIs.

## Goals / Non-Goals

**Goals:**
- The six listed tests are deterministic under any host load.
- One shared timer port, fake and contract suite; the web daemon uses it.
- Production behaviour and defaults of the three adapters are unchanged.
- A guard refuses a new test that asserts a timeout outcome over a bare numeric deadline.

**Non-Goals:**
- Migrating `session-pool`'s `PoolTimers` or the verify runner's `schedule` to the shared port. They have a different shape (`after` returning a cancel handle; a callback) and are already injected and deterministic; folding them in is a refactor with no flaky test behind it.
- Routing bounded waits for an external process (the ACP stdout drain cap and exit grace, the MCP `closeWithin` cap, the verify kill grace) through the port. They pace a wait for a process to go away and decide no outcome a test asserts, which `test-determinism` already allows.
- Changing when the deadline starts: process start-up still counts toward it.

## Decisions

**D1. Shared `Timers` port in `@livespec/contracts`.** The port keeps the shape of the web daemon's `Timers` (`setTimeout(fn, ms)`, `clearTimeout(handle)`), so the daemon and its tests switch by import only. Alternatives: per-adapter options (four copies, three fakes), a narrow `Deadline` port (leaves the daemon's `Timers` beside it). Public contract: decided here, full shape in plan.md `Contracts`.

**D2. Opaque handle.** The port's handle is an opaque `TimerHandle` type, not `ReturnType<typeof setTimeout>`, so the fake does not have to forge a runtime timer object and callers cannot treat a handle as a number. It is branded with an exported runtime symbol, so adapters build handles without a type assertion (production lint forbids them); it is opaque by convention, since only the issuing `Timers` maps a handle to a timer. `systemTimers` is the one place that converts between the runtime handle and `TimerHandle`. `clearTimeout` accepts `undefined` and an already fired or cleared handle and does nothing, as the runtime does.

**D3. `ManualTimers` fake.** It records armed timers and runs none until told. It exposes the number of pending timers (so a test can wait until the deadline is armed) and a call that fires the pending ones in arming order and returns how many ran. It keeps no notion of elapsed time: the tests need "the deadline expires now", not a time axis, and `ManualClock` already covers time. A `describeTimersContract` suite checks what both `systemTimers` and the fake guarantee (a timer runs once, a cleared timer never runs, clearing `undefined` or a spent handle is a no-op); the fake's firing control is tested in its own test file.

**D4. Adapter injection.** `createAcpProbe` already takes an `internal` options object; `sdkMcpProbe` and `BunVerify` take options. Each gains an optional `timers` defaulting to `systemTimers`, and uses it only for the deadline that yields the `timeout` outcome (rule: a timer that decides an outcome goes through the port; a bounded wait for a process to exit stays real). For `sdkMcpProbe` the option goes on the factory, not on each `listTools` call, since timers are a dependency, not a request parameter.

**D5. Test shape.** Each reworked test injects `ManualTimers`, waits on an observable signal (the pid recorded by the fixture and one pending timer), fires the deadline, then asserts the outcome and that the pid is dead. Waiting uses a bounded poll on the signal, as the **Tests wait on observable signals** requirement allows; the `timeoutMs` value passed becomes irrelevant and is set to the adapter default or a large value. The verify test's "resolves within one second" bound is measured from the fire call.

**D6. Guard R6.** In `tests/repo/determinism-scan.ts`, a scan finds each test case in package test files that passes a numeric literal `timeoutMs` and asserts a timeout outcome (`"timeout"` code or `timedOut`) without referring to `ManualTimers`. Offences reconcile against a reasoned allow-list (file, line, count, reason), the same mechanism as R1, so tests that assert only the timeout result over a small deadline and observe no start-up side effect (git runner, forge HTTP, provider catalog) are listed with that reason. Stale entries fail as for R1. A per-test-case scope (not per file) keeps one injected test from whitelisting its neighbours. Alternative considered: flag only tests that also read a pid; rejected because the start-up side effect can take other forms (a recorded request), and the allow-list makes the exemptions explicit.

## Risks / Trade-offs

- [The fake fires before the adapter armed its deadline, so nothing fires] → tests wait for one pending timer before firing, and assert the fired count is 1.
- [Text-based R6 misses a deadline built from a constant or helper] → the guard targets the literal pattern that caused #256, as R1–R5 do; the scan has its own unit tests, and the mutation check (reintroducing `timeoutMs: 200` with a pid assertion) must fail it.
- [R6 allow-list grows into a dump] → each entry needs a reason stating that the test observes no start-up side effect; stale entries fail.
- [Tests no longer exercise the real deadline] → the default `systemTimers` path stays covered by the timers contract suite and by the remaining adapter tests that use real timers with generous deadlines (success paths, protocol errors).

## Migration Plan

Additive. The new option defaults to today's behaviour; the daemon's local `timers.ts` is deleted in the same change and its importers point at `@livespec/contracts` (`Timers` from the root entry, `systemTimers` from `system`). Rollback is a revert of the change.

## Open Questions

None.
