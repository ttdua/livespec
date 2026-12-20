# Deterministic Process Timeouts Implementation Plan

> Executed via `/opsx-apply`, which chooses the executor.
> Spec reference: this change's `specs/` and `design.md`.

**Goal:** The process-adapter timeout tests (#256 and its five siblings) pass under any host load, because the test, not the wall clock, decides when the deadline expires.

**Architecture:** A `Timers` port in `@livespec/contracts` (`systemTimers` in `system`, `ManualTimers` in `fakes`, `describeTimersContract` in `testing`) is injected as an optional dependency into `createAcpProbe`, `sdkMcpProbe` and `BunVerify`, defaulting to `systemTimers`. Tests fire the deadline after the start-up side effect is observable. Guard R6 in `tests/repo` refuses a timeout assertion over a bare numeric deadline.

**Tech Stack:** Bun, TypeScript, `bun:test`, oxlint/oxfmt.

## Global Constraints

- Production behaviour unchanged: defaults stay the runtime timers; start-up time counts toward the deadline (design Non-Goals).
- Only the deadline that yields the `timeout` outcome goes through `Timers`; bounded waits for a process to exit (ACP `STDOUT_DRAIN_CAP_MS`/`EXIT_GRACE_MS`, MCP `closeWithin`, verify kill grace) stay on real timers (design D4).
- `@livespec/contracts` keeps no dependencies; only `testing/` and `*.test.ts` import `bun:test`; the infrastructure guard refuses foreign imports, `Date.now`, `Math.random` and `Bun.` outside `system/` (domain-contracts spec). It does not scan timers: keeping the runtime `setTimeout` behind `systemTimers` is a convention here.
- No type assertion in production code (`consistent-type-assertions: never`, `no-unsafe-type-assertion`); `ports/timers/fake.ts` gets no test-file lint relaxation.
- No raised wall-clock deadline or test timeout as a fix; no retries (AGENTS.md flaky rule).
- No new lint suppression; exact versions; English in code and commits.

## Review Focus

1. Firing before the adapter armed its deadline → every reworked test waits for `pending() === 1` and asserts `runPending()` returns 1.
2. Handle misuse: clearing a handle from `systemTimers` that already fired, or `undefined` → contract suite "Clearing nothing is harmless".
3. A reworked test still passing a small `timeoutMs` that a slow host could hit before the fake fires → reworked tests pass `timeoutMs: 600_000` so only the fake can expire them.
4. R6 whitelisting a neighbour: one injected test in a file must not hide a bare deadline in the next test case → scan unit test "scopes per test case".
5. Daemon heartbeat regression after the import switch → existing `tests/web/daemon/stream-heartbeat.test.ts` and `serve-options.test.ts` run unchanged.
6. The verify "within 1000 ms of the fire call" bound stays wall-clock under load (spec-required) → if a load check run fails on it, report it; do not widen the bound.

---

## Contracts

| Name | new / modified | Shape | public |
|---|---|---|---|
| `timerHandleBrand` / `TimerHandle` | new | `export const timerHandleBrand: unique symbol = Symbol("TimerHandle")`; `interface TimerHandle { readonly [timerHandleBrand]: true }`; a handle is `Object.freeze({ [timerHandleBrand]: true as const })` (no cast). Opaque by convention: a caller could build one, but only the issuing `Timers` maps it to a timer. From `@livespec/contracts` root | yes |
| `Timers` | new | `interface Timers { setTimeout(fn: () => void, ms: number): TimerHandle; clearTimeout(handle: TimerHandle \| undefined): void }`, from root | yes |
| `systemTimers` | new | `const systemTimers: Timers`, from `@livespec/contracts/system`; maps each `TimerHandle` to the runtime handle through a module-private `WeakMap` (no type cast) | yes |
| `ManualTimers` | new | `class ManualTimers implements Timers { pending(): number; runPending(): number }`, from `@livespec/contracts/fakes`; `runPending` runs the timers pending at call time in arming order and returns how many ran | yes |
| `TimersSubject` / `describeTimersContract` | new | `type TimersSubject = { timers: Timers; bringDue(): Promise<void> }`; `describeTimersContract(label: string, setup: () => TimersSubject \| Promise<TimersSubject>): void`, from `@livespec/contracts/testing`; suite arms with `ms = 0` | yes |
| `createAcpProbe` internal options | modified | `createAcpProbe(internal?: { onSpawn?: (cwd: string) => void; timers?: Timers }): AgentProbe` | yes |
| `sdkMcpProbe` | modified | `sdkMcpProbe(options?: { timers?: Timers }): McpProbe` | yes |
| `BunVerifyOptions` | modified | `{ readonly killGraceMs?: number; readonly timers?: Timers }` | yes |
| `apps/web/src/lib/server/daemon/timers.ts` | removed | importers use `Timers` from `@livespec/contracts` and `systemTimers` from `@livespec/contracts/system` | no |
| `DEADLINE_ALLOWED` | new | `readonly Reasoned[]` in `tests/repo/deadline-allow-list.ts` (`Reasoned` from `timer-allow-list.ts`) | no |
| `injectedDeadlines` | new | `injectedDeadlines(file: string, source: string): number[]` in `tests/repo/determinism-scan.ts` | no |

---

## Task 1: Timers port in contracts — implements 1

**Covers:** 1.1, 1.2, 1.3, 1.4, 1.5
**Difficulty:** Normal
**Blocked by:** none

**Files:**
- Create: `packages/contracts/src/ports/timers/port.ts`, `packages/contracts/src/ports/timers/fake.ts`, `packages/contracts/src/ports/timers/fake.test.ts`, `packages/contracts/src/system/timers.ts`, `packages/contracts/src/testing/timers.ts`
- Modify: `packages/contracts/src/index.ts`, `packages/contracts/src/system/index.ts`, `packages/contracts/src/fakes/index.ts`, `packages/contracts/src/testing/index.ts`, `packages/contracts/src/system/system.test.ts`, `tests/repo/contracts-entries.test.ts`, `tests/repo/timer-allow-list.ts`

**Interfaces:**
- Produces: `TimerHandle`, `Timers`, `systemTimers`, `ManualTimers`, `TimersSubject`, `describeTimersContract` (see Contracts).

- [ ] **Step 1: Write the contract suite** `packages/contracts/src/testing/timers.ts` with `describe("Timers contract: ${label}")` and tests named exactly after the spec scenarios:
  - "A timer runs once": arm `fn` with 0 ms, `await bringDue()` twice, `expect(calls).toBe(1)`.
  - "A cleared timer never runs": arm, clear, `await bringDue()`, `expect(calls).toBe(0)`.
  - "Clearing nothing is harmless": arm `a`, `bringDue` (a ran); arm `b`; then `clearTimeout(undefined)` and `clearTimeout(handleA)`; `bringDue`; `expect([a, b]).toEqual([1, 1])` (b, armed before the clears, still runs).
- [ ] **Step 2: Wire the suite** in `system/system.test.ts` as `describeTimersContract("systemTimers", () => ({ timers: systemTimers, bringDue: () => new Promise((r) => setTimeout(r, 5)) }))` and in `ports/timers/fake.test.ts` as `describeTimersContract("ManualTimers", () => { const timers = new ManualTimers(); return { timers, bringDue: async () => void timers.runPending() }; })`.
- [ ] **Step 3: Add fake-only test** "Manual timers run only when told" in `fake.test.ts`: arm `a` (10_000 ms) then `b` (5 ms); `expect(timers.pending()).toBe(2)`; `expect(timers.runPending()).toBe(2)`; order is `["a", "b"]`; `expect(timers.pending()).toBe(0)`.
- [ ] **Step 4: Run** `bun test packages/contracts/src/ports/timers packages/contracts/src/system`. Expected: FAIL (modules missing).
- [ ] **Step 5: Implement** `port.ts` (`timerHandleBrand`, `TimerHandle`, `Timers`), `system/timers.ts` (`systemTimers` with a private `WeakMap<TimerHandle, ReturnType<typeof setTimeout>>`; the handle is `Object.freeze({ [timerHandleBrand]: true as const })`; deleting the map entry on fire and on clear), `fake.ts` (`ManualTimers`: an insertion-ordered `Map` of pending timers; `runPending` snapshots then runs, so a timer armed while running waits for the next call). Export from `index.ts` (root: `./ports/timers/port.ts`), `system/index.ts`, `fakes/index.ts`, `testing/index.ts`.
- [ ] **Step 6: Extend entries test** `tests/repo/contracts-entries.test.ts`: import `ManualTimers`, `systemTimers`, `describeTimersContract`; add `describeTimersContract("entries", () => ({ timers: systemTimers, bringDue: () => new Promise((r) => setTimeout(r, 5)) }))`.
- [ ] **Step 7: Allow-list the suite's arming lines for R1**: `testing/timers.ts` sits under `packages/*/src/testing/`, so each `timers.setTimeout(` line there is an R1 offence. Add one `TIMER_ALLOWED` entry per distinct trimmed line (with its count) in `tests/repo/timer-allow-list.ts`, reason: "arms the Timers port under test; the subject's `bringDue` decides when it runs".
- [ ] **Step 8: Run** `bun test packages/contracts tests/repo && bun run typecheck && bun run lint`. Expected: PASS, no type assertion and no suppression.
- [ ] **Step 9: Commit** `feat(contracts): add Timers port with system adapter and manual fake`.

---

## Task 2: Web daemon on the shared port — implements 2

**Covers:** 2.1, 2.2
**Difficulty:** Easy
**Blocked by:** Task 1

**Files:**
- Modify: `apps/web/src/lib/server/daemon/daemon.ts`, `apps/web/src/lib/server/daemon/stream-heartbeat.ts`, `tests/web/support/helpers.ts`, `tests/web/daemon/stream-heartbeat.test.ts`
- Delete: `apps/web/src/lib/server/daemon/timers.ts`

**Interfaces:**
- Consumes: `Timers`, `TimerHandle`, `systemTimers` (Task 1).

- [ ] **Step 1: Switch imports** to `import type { Timers, TimerHandle } from "@livespec/contracts"` and `import { systemTimers } from "@livespec/contracts/system"`; in `heartbeatBody` type `timer` as `TimerHandle | undefined`; `trackTimers().live` becomes `Set<TimerHandle>`, and its `clearTimeout(id)` deletes from `live` only when `id !== undefined`. The two R1 allow-list lines of `helpers.ts` keep their text.
- [ ] **Step 2: Delete** `apps/web/src/lib/server/daemon/timers.ts`; `rg "daemon/timers"` returns nothing.
- [ ] **Step 3: Run** `bun test tests/web/daemon tests/repo && bun run typecheck && bun run lint`. Expected: PASS, tests unchanged in behaviour.
- [ ] **Step 4: Commit** `refactor(web): daemon uses the shared Timers port`.

---

## Task 3: ACP probe deadline through Timers — implements 3

**Covers:** 3.1, 3.2, 3.3
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Modify: `packages/model-pools/src/adapters/acp-probe/index.ts`, `packages/model-pools/src/adapters/acp-probe/acp-probe.test.ts`

**Interfaces:**
- Consumes: `Timers`, `TimerHandle`, `systemTimers`, `ManualTimers` (Task 1).
- Produces: `createAcpProbe(internal?: { onSpawn?; timers?: Timers })`.

- [ ] **Step 1: Add test helper** `expireAfter(scenario, ready: (recs) => boolean)` at module level in `acp-probe.test.ts`, before the first `describe`: creates `ManualTimers`, starts `createAcpProbe({ timers }).check(agent, { timeoutMs: 600_000 })` without awaiting, polls (bounded loop of `Bun.sleep(10)`, 300 iterations, so under the 5 s Bun test timeout; then throw "start-up signal not observed") until `ready(await records())` and `timers.pending() === 1`, then `expect(timers.runPending()).toBe(1)`, awaits the result, expects `ok` false and returns the error.
- [ ] **Step 2: Rework tests** (names unchanged): "agent that never answers" → `ready` = a record with `pid`; "agent that spawned a grandchild leaves no process behind" → `pid` and `grandchildPid` recorded; "agent that hangs after the session is opened" → `pid` and `method === "session/set_config_option"` recorded. Each keeps `expect(error.code).toBe("timeout")` and the dead-pid assertions.
- [ ] **Step 3: Run** `bun test packages/model-pools/src/adapters/acp-probe`. Expected: the three tests FAIL with "start-up signal not observed" (the injected timer is never armed, `pending()` stays 0); the un-injected probe keeps running on its 600 s real deadline until the test process exits, which is expected for RED.
- [ ] **Step 4: Implement**: in `createAcpProbe`, `const timers = internal.timers ?? systemTimers`; arm the deadline with `timers.setTimeout`, type `timer` as `TimerHandle | undefined`, clear with `timers.clearTimeout`. `process.ts` unchanged.
- [ ] **Step 5: Run** the file, then `bun run typecheck && bun run lint`. Expected: PASS (15/15).
- [ ] **Step 6: Load check** while `bun test` runs in a second shell: `bun test packages/model-pools/src/adapters/acp-probe/acp-probe.test.ts -t "never answers|grandchild|hangs after" --rerun-each 50`. Expected: 150 pass, 0 fail. Record both commands and the counts in the commit body.
- [ ] **Step 7: Commit** `fix(model-pools): probe deadline through Timers; timeout tests fire it after start-up (#256)`.

---

## Task 4: MCP SDK probe deadline through Timers — implements 4

**Covers:** 4.1, 4.2, 4.3
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Modify: `packages/mcp-library/src/adapters/sdk-probe.ts`, `packages/mcp-library/src/adapters/sdk-probe.test.ts`, `tests/repo/timeout-baseline.json`

**Interfaces:**
- Consumes: `Timers`, `TimerHandle`, `systemTimers`, `ManualTimers` (Task 1).
- Produces: `sdkMcpProbe(options?: { timers?: Timers })`.

- [ ] **Step 1: Rework "Server that never answers"**: `const timers = new ManualTimers()`; start `sdkMcpProbe({ timers }).listTools(stdio("silent-server.ts", { FIXTURE_PID_FILE: pidFile }), { timeoutMs: 600_000 })` unawaited; `rmSync(pidFile, { force: true })` first, so a file from an earlier `--rerun-each` run cannot satisfy the poll; bounded poll (as Task 3) until `pidFile` exists with a non-empty, numeric body and `timers.pending() === 1`; `expect(timers.runPending()).toBe(1)`; then the existing `timeout` and dead-pid assertions. Drop the `10_000` test-timeout argument and delete its now stale entry in `tests/repo/timeout-baseline.json`.
- [ ] **Step 2: Run** `bun test packages/mcp-library/src/adapters/sdk-probe.test.ts -t "never answers"`. Expected: FAIL (poll throws, no timer armed).
- [ ] **Step 3: Implement**: `sdkMcpProbe(options = {})`, `const timers = options.timers ?? systemTimers`, pass `timers` into `run` as a parameter and arm/clear the deadline through it. `closeWithin` keeps the global `setTimeout`.
- [ ] **Step 4: Run** the file, `bun test tests/repo -t R4`, then `bun run typecheck && bun run lint`. Expected: PASS.
- [ ] **Step 5: Load check** beside a parallel `bun test`: `bun test packages/mcp-library/src/adapters/sdk-probe.test.ts -t "never answers" --rerun-each 50`. Expected: 50 pass, 0 fail.
- [ ] **Step 6: Commit** `fix(mcp-library): probe deadline through Timers; timeout test fires it after start-up`.

---

## Task 5: Verify runner deadline through Timers — implements 5

**Covers:** 5.1, 5.2, 5.3
**Difficulty:** Normal
**Blocked by:** Task 1

**Files:**
- Modify: `packages/repo-git/src/verify/bun-verify.ts`, `packages/repo-git/test/bun-verify.contract.test.ts`

**Interfaces:**
- Consumes: `Timers`, `TimerHandle`, `systemTimers`, `ManualTimers` (Task 1).
- Produces: `BunVerifyOptions.timers`.

- [ ] **Step 1: Rework "Descendants are stopped on timeout"**: `new BunVerify({ killGraceMs: 100, timers })` with a fresh `ManualTimers`; `timeoutMs: 600_000`; start unawaited; bounded poll until `grandchild.pid` exists with a non-empty body and `timers.pending() === 1`; `const fired = performance.now(); expect(timers.runPending()).toBe(1)`; await; assert `cannot-run`/`timeout`, `performance.now() - fired < 1000`, and the grandchild dead (existing bounded liveness loop).
- [ ] **Step 2: Rework "a process ignoring TERM is killed and the pipe abandoned"** the same way, waiting for both `gc.pid` and `leader.pid`; keep its dead-pid loop; drop the `< 5000` from-start bound (replaced by the deadline control).
- [ ] **Step 3: Run** `bun test packages/repo-git/test/bun-verify.contract.test.ts`. Expected: FAIL (no timer armed).
- [ ] **Step 4: Implement**: `#timers = options.timers ?? systemTimers` in the constructor; in `#supervise` arm the `req.timeoutMs` deadline through it and clear it in `finally`. `Supervision`'s grace timers stay global.
- [ ] **Step 5: Run** the file, `bun test packages/repo-git`, then `bun run typecheck && bun run lint`. Expected: PASS.
- [ ] **Step 6: Load check** beside a parallel `bun test`: `bun test packages/repo-git/test/bun-verify.contract.test.ts -t "Descendants|ignoring TERM" --rerun-each 50`. Expected: 100 pass, 0 fail.
- [ ] **Step 7: Commit** `fix(repo-git): verify deadline through Timers; timeout tests fire it after start-up`.

---

## Task 6: Guard R6 for injected deadlines — implements 6

**Covers:** 6.1, 6.2, 6.3, 6.4, 6.5
**Difficulty:** Hard
**Blocked by:** Task 3, Task 4, Task 5

**Files:**
- Create: `tests/repo/deadline-allow-list.ts`
- Modify: `tests/repo/determinism-scan.ts`, `tests/repo/test-determinism.test.ts`

**Interfaces:**
- Consumes: `codeOnly`, `lineAt` (`tests/repo/source-tokens.ts`), `reconcile`, `trimmedLine`, `Reasoned`.
- Produces: `injectedDeadlines`, `DEADLINE_ALLOWED`.

- [ ] **Step 1: Write scan unit tests** in `describe("injectedDeadlines")`:
  - "flags a numeric deadline with a timeout assertion": source `test("a", async () => {\n  const e = await failure({ timeoutMs: 200 });\n  expect(e.code).toBe("timeout");\n});` → `[2]`.
  - "flags `timedOut`": same with `expect(r.timedOut).toBe(true)` → `[2]`.
  - "accepts an injected ManualTimers": add `const timers = new ManualTimers();` in the same test → `[]`.
  - "scopes per test case": first test injects, second (bare `timeoutMs: 200` + `"timeout"`) does not → only the second test's deadline line.
  - "ignores a test without a timeout assertion": `timeoutMs: 200` with `expect(r.ok).toBe(true)` → `[]`.
  - "ignores comments": `// timeoutMs: 200` with a `"timeout"` assertion → `[]`.
- [ ] **Step 2: Run** `bun test tests/repo/test-determinism.test.ts -t injectedDeadlines`. Expected: FAIL (export missing).
- [ ] **Step 3: Implement** `injectedDeadlines(file, source): number[]` in `determinism-scan.ts`: split `codeOnly(source)` at each match of `(?<![\w$.])(?:test|it)(?:\.\w+)*\s*\(` (so `re.test(` is not a boundary; `test.each(...)(` starts one slice) into test-case slices, the text before the first match being its own slice; in a slice, a `timeoutMs:\s*<number literal>` match counts when the slice of the original source (strings kept) contains `"timeout"`/`'timeout'` or `timedOut`, and the code slice does not contain `ManualTimers`; return the line of each match. Document the heuristic limits in the file header as R6, as for R1–R4: only a `timeoutMs: <literal>` written inside the test case is seen; a deadline passed through a helper parameter (for example `failure(scenario, 200)`) is not.
- [ ] **Step 4: Run** the scan tests. Expected: PASS.
- [ ] **Step 5: Add repository rule** `test("R6: timeout tests inject their deadline or are listed", …)` over `loadNonEmpty(["**/*.test.ts"])`, `reconcile(offences(sources, injectedDeadlines), DEADLINE_ALLOWED)` expecting `{ unlisted: [], stale: [] }`.
- [ ] **Step 6: Fill `DEADLINE_ALLOWED`** from the R6 output, one entry per offence, each reason stating why it observes no start-up side effect. Expected entries (verify against the output; adjust count by trimmed line): `packages/repo-git/src/git-cli/runner.test.ts` (`timeoutMs: 100,` ×3, `timeoutMs: 30_000,`, the `--version` call with `timeoutMs: 5000`), `packages/repo-git/src/verify/runner.test.ts` (scripted fake, `timeoutMs: 10`), `packages/repo-git/test/verify-runner.e2e.test.ts` (`timeoutMs: 200`, asserts outcome only), `packages/model-pools/src/adapters/provider-catalog.test.ts` (HTTP, `timeoutMs: 50`), `packages/model-pools/src/fakes/probe.test.ts` (two distinct lines) and `packages/mcp-library/src/fakes/fakes.test.ts` (two distinct lines) (fakes, no process), `packages/mcp-library/src/adapters/sdk-probe.test.ts` ("tools/list error -32001 is timeout": protocol code, generous deadline), `tests/web/composition/units-adapters.test.ts` (asserts the forwarded value; count from the R6 output). No reworked test of Tasks 3–5 appears.
- [ ] **Step 7: Run** `bun test tests/repo`. Expected: PASS.
- [ ] **Step 8: Mutation check**: in `acp-probe.test.ts` add a test calling `createAcpProbe().check(await agentFor({ mode: "hang-initialize" }), { timeoutMs: 200 })` and asserting `"timeout"` and the recorded pid; run `bun test tests/repo/test-determinism.test.ts -t R6`; expected FAIL naming `packages/model-pools/src/adapters/acp-probe/acp-probe.test.ts`; revert; rerun, PASS. Also remove one allow-listed test line temporarily and confirm the stale entry fails; revert.
- [ ] **Step 9: Run** `bun run check`. Expected: all five steps pass.
- [ ] **Step 10: Commit** `test(repo): R6 refuses timeout tests over a bare wall-clock deadline`.

---

## Scenario → test

- A timer runs once → `testing/timers.ts` "A timer runs once" (systemTimers, ManualTimers, entries)
- A cleared timer never runs → `testing/timers.ts` "A cleared timer never runs"
- Clearing nothing is harmless → `testing/timers.ts` "Clearing nothing is harmless"
- Manual timers run only when told → `ports/timers/fake.test.ts` "Manual timers run only when told"
- Entry points resolve → `tests/repo/contracts-entries.test.ts` (extended in Task 1) + `bun run check`
- Every port has a suite run against its fake → `ports/timers/fake.test.ts` `describeTimersContract("ManualTimers")`
- Subjects carry adapter fixtures → `TimersSubject.bringDue` type (type-checked by `bun run typecheck`)
- A broken fake fails its suite → existing `tests/repo/contracts-broken-fake.test.ts` (unchanged mechanism)
- Timers suite runs against the system adapter → `system/system.test.ts` `describeTimersContract("systemTimers")`
- Command that cannot start (model-pools) → `acp-probe.test.ts` "command that cannot start" (unchanged)
- Agent that never answers → `acp-probe.test.ts` "agent that never answers" (Task 3)
- Agent that hangs after the session is opened → `acp-probe.test.ts` "agent that hangs after the session is opened" (Task 3)
- Agent without a model option → `acp-probe.test.ts` "agent without a model option" (unchanged)
- Check lists tools → `mcp-library/src/server/check.test.ts` (unchanged)
- Check records variable resolutions → `mcp-library/src/server/check.test.ts` (unchanged)
- Check stored before resolutions were recorded → `mcp-library/src/store/repository.test.ts` (unchanged)
- Stdio server checked through the SDK probe → `sdk-probe.test.ts` (unchanged)
- Server that never answers → `sdk-probe.test.ts` "Server that never answers" (Task 4)
- Command that cannot start (mcp-library) → `sdk-probe.test.ts` "Command that cannot start" (unchanged)
- Descendants are stopped on timeout → `bun-verify.contract.test.ts` "Descendants are stopped on timeout" (Task 5)
- A process ignoring TERM is stopped on timeout → `bun-verify.contract.test.ts` "a process ignoring TERM is killed and the pipe abandoned" (Task 5)
- New meaning-carrying timer is refused → `test-determinism.test.ts` `meaningTimers` + R1 (unchanged)
- Write then exec is refused → `writeThenExec` + R3 (unchanged)
- Freed port is refused → `freedPortCalls` + R2 (unchanged)
- Unexplained timeout raise is refused → `timeoutOverrides` + R4 (unchanged)
- Stale baseline entry is refused → `reconcile` "names a stale entry" + R4 (unchanged)
- Fixture modes run at the default timeout → R4 fixture-modes assertion (unchanged)
- Wall-clock deadline in a timeout test is refused → `injectedDeadlines` "flags a numeric deadline with a timeout assertion" + Task 6 Step 8 mutation check
- Injected deadline is accepted → `injectedDeadlines` "accepts an injected ManualTimers"
- Timeout-only test is allowed with a reason → R6 rule with `DEADLINE_ALLOWED` + `reconcile` "names a stale entry" + Task 6 Step 8 stale check
