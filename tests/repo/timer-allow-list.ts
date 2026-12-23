import type { Allowed } from "./determinism-scan";

export type Reasoned = Allowed & { readonly reason: string };

/** R1 allow-list: bounded waits and keep-alives that decide no outcome. */
export const TIMER_ALLOWED: readonly Reasoned[] = [
  {
    file: "e2e/chrome-headless.ts",
    line: "await new Promise((resolve) => setTimeout(resolve, 50));",
    count: 1,
    reason: "start poll, bounded by STARTUP_TIMEOUT_MS; waits for the port to listen",
  },
  {
    file: "e2e/chrome-headless.ts",
    line: 'const timer = setTimeout(() => signalGroup("SIGKILL"), STOP_GRACE_MS);',
    count: 1,
    reason: "stop grace timer; escalates to SIGKILL, cleared when the child exits",
  },
  {
    file: "tests/e2e/support/quiet-window.ts",
    line: "await test.step(`quiet ${ms} ms: ${reason}`, () => new Promise((done) => setTimeout(done, ms)));",
    count: 1,
    reason:
      "`quietFor`: the named window of a negative check; its length is the caller's, in the step name",
  },
  {
    file: "packages/contracts/tests/testing/agent-session.ts",
    line: "for (let i = 0; i < n; i++) await new Promise((resolve) => setTimeout(resolve, 0));",
    count: 1,
    reason: "`yieldTurns`: counts event-loop turns before a negative running check; reads no clock",
  },
  {
    file: "packages/contracts/tests/testing/agent-session.ts",
    line: "await new Promise((resolve) => setTimeout(resolve, 10));",
    count: 1,
    reason: "`until` poll, bounded by an iteration count",
  },
  {
    file: "packages/contracts/tests/testing/forge.ts",
    line: "if (i > 0) await new Promise((resolve) => setTimeout(resolve, POLL_MS));",
    count: 2,
    reason:
      "both POLL_MS polls of a real forge's eventually consistent search index, bounded by attempts",
  },
  {
    file: "packages/contracts/tests/testing/timers.ts",
    line: "timers.setTimeout(() => {",
    count: 2,
    reason: "arms the Timers port under test; the subject's `bringDue` decides when it runs",
  },
  {
    file: "packages/contracts/tests/testing/timers.ts",
    line: "const handle = timers.setTimeout(() => {",
    count: 1,
    reason: "arms the Timers port under test; the subject's `bringDue` decides when it runs",
  },
  {
    file: "packages/contracts/tests/testing/timers.ts",
    line: "const handleA = timers.setTimeout(() => {",
    count: 1,
    reason: "arms the Timers port under test; the subject's `bringDue` decides when it runs",
  },
  {
    file: "packages/mcp-library/tests/fixtures/silent-server.ts",
    line: "setInterval(() => {}, 1000);",
    count: 1,
    reason: "keep-alive of a server that never answers; the empty callback decides nothing",
  },
  {
    file: "packages/model-pools/tests/fixtures/fake-acp-agent.ts",
    line: "setInterval(() => {}, 1000);",
    count: 2,
    reason: "keep-alive that holds the process open; the empty callback decides nothing",
  },
  {
    file: "packages/session-pool/tests/testing/fake-acp-agent.ts",
    line: "setInterval(() => {",
    count: 1,
    reason: "reads the control file the test appends to; every effect is an explicit control line",
  },
  {
    file: "packages/session-pool/tests/testing/support.ts",
    line: "await Bun.sleep(5);",
    count: 1,
    reason: "`until` poll, bounded by its timeout",
  },
  {
    file: "tests/support/web-binary.ts",
    line: "await Bun.sleep(20);",
    count: 1,
    reason: "poll bounded by a deadline; decides nothing",
  },
  {
    file: "tests/web/support/helpers.ts",
    line: "setTimeout(fn, ms) {",
    count: 1,
    reason:
      "`trackTimers` wrapper: forwards the code under test's own setTimeout (delay optionally shortened) and records it in `live`; starts no timer of its own",
  },
  {
    file: "tests/web/support/helpers.ts",
    line: "const id = systemTimers.setTimeout(",
    count: 1,
    reason:
      "`trackTimers` forwarding call to the system timer for a timer the code under test asked for",
  },
  {
    file: "tests/web/support/sessions.ts",
    line: "await Bun.sleep(5);",
    count: 1,
    reason: "`until` poll, bounded by its timeout",
  },
  {
    file: "packages/contracts/tests/ports/timers/fake.ts",
    line: "setTimeout(fn: () => void, _ms: number): TimerHandle {",
    count: 1,
    reason: "declares the `setTimeout` method of `ManualTimers`; starts no timer",
  },
  {
    file: "packages/forge/tests/support/cassette.ts",
    line: "const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));",
    count: 1,
    reason: "record mode only: the default pause for a real forge's eventually consistent lists",
  },
  {
    file: "packages/forge/tests/support/cassette.ts",
    line: 'if (settleMs > 0 && sent.method !== "GET") await sleep(settleMs);',
    count: 1,
    reason: "record mode only: the one use of that pause; replay never waits",
  },
  {
    file: "packages/session-pool/tests/acp/smoke/support.ts",
    line: "for (let waited = 0; find() === undefined && waited < ms; waited += 50) await Bun.sleep(50);",
    count: 1,
    reason: "`waitForTurnEnd` poll of a real agent, bounded by `ms`",
  },
  {
    file: "packages/session-pool/tests/acp/test-support.ts",
    line: "for (let i = 0; i < ms / 10 && !predicate(); i++) await Bun.sleep(10);",
    count: 1,
    reason: "`until` poll, bounded by an iteration count",
  },
];
