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
    file: "packages/contracts/src/testing/agent-session.ts",
    line: "for (let i = 0; i < n; i++) await new Promise((resolve) => setTimeout(resolve, 0));",
    count: 1,
    reason: "yields n event-loop turns; counts turns, reads no clock and decides no outcome",
  },
  {
    file: "packages/contracts/src/testing/agent-session.ts",
    line: "await new Promise((resolve) => setTimeout(resolve, 10));",
    count: 1,
    reason: "`until` poll, bounded by an iteration count",
  },
  {
    file: "packages/contracts/src/testing/forge.ts",
    line: "if (i > 0) await new Promise((resolve) => setTimeout(resolve, POLL_MS));",
    count: 2,
    reason:
      "both POLL_MS polls of a real forge's eventually consistent search index, bounded by attempts",
  },
  {
    file: "packages/mcp-library/test/fixtures/silent-server.ts",
    line: "setInterval(() => {}, 1000);",
    count: 1,
    reason: "keep-alive of a server that never answers; the empty callback decides nothing",
  },
  {
    file: "packages/model-pools/test/fixtures/fake-acp-agent.ts",
    line: "setInterval(() => {}, 1000);",
    count: 2,
    reason: "keep-alive that holds the process open; the empty callback decides nothing",
  },
  {
    file: "packages/session-pool/src/testing/fake-acp-agent.ts",
    line: "setInterval(() => {",
    count: 1,
    reason: "reads the control file the test appends to; every effect is an explicit control line",
  },
  {
    file: "packages/session-pool/src/testing/support.ts",
    line: "await Bun.sleep(5);",
    count: 1,
    reason: "`until` poll, bounded by its timeout",
  },
  {
    file: "tests/web/support/helpers.ts",
    line: "setTimeout(fn, ms) {",
    count: 1,
    reason:
      "recording wrapper over the injected timer port; schedules only what the code under test asks for",
  },
  {
    file: "tests/web/support/helpers.ts",
    line: "const id = systemTimers.setTimeout(",
    count: 1,
    reason: "recording wrapper over the injected timer port",
  },
  {
    file: "tests/web/support/sessions.ts",
    line: "await Bun.sleep(5);",
    count: 1,
    reason: "`until` poll, bounded by its timeout",
  },
];
