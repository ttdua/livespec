import type { Reasoned } from "./timer-allow-list";

/** R6 allow-list: tests over a literal deadline whose outcome does not depend on how fast something starts. */
export const DEADLINE_ALLOWED: readonly Reasoned[] = [
  {
    file: "packages/repo-git/tests/git-cli/runner.test.ts",
    line: 'const result = await bunCommandRunner(["--version"], { env: {}, timeoutMs: 5000 });',
    count: 1,
    reason:
      "runs `--version` to completion under a generous deadline; no timeout fires and no process start-up side effect is observed",
  },
  {
    file: "packages/repo-git/tests/git-cli/runner.test.ts",
    line: "timeoutMs: 100,",
    count: 3,
    reason:
      "asserts only the timeout result of the git runner over a short deadline; observes no process start-up side effect",
  },
  {
    file: "packages/repo-git/tests/git-cli/runner.test.ts",
    line: "timeoutMs: 30_000,",
    count: 1,
    reason:
      "asserts `aborted` and `timedOut` false under a generous deadline; observes no process start-up side effect",
  },
  {
    file: "packages/repo-git/tests/verify/runner.test.ts",
    line: 'const slow = await runToEnd(h, { command: "slow", timeoutMs: 10 });',
    count: 1,
    reason:
      "scripted fake harness, no process is spawned; observes no process start-up side effect",
  },
  {
    file: "packages/repo-git/tests/verify-runner.e2e.test.ts",
    line: 'const slow = await s.run("sleep 2", { timeoutMs: 200 });',
    count: 1,
    reason:
      "spawns `sleep 2` but asserts only the stored outcome, never a pid or other artefact of start-up",
  },
  {
    file: "packages/model-pools/tests/adapters/provider-catalog.test.ts",
    line: 'const result = await httpProviderModelCatalog({ timeoutMs: 50 }).list(provider(base), "k");',
    count: 1,
    reason:
      "HTTP request to a local server, no process start; observes no process start-up side effect",
  },
  {
    file: "packages/model-pools/tests/fakes/probe.test.ts",
    line: 'expect(await probe.check(agentOf("pi"), { timeoutMs: 5 })).toEqual(ok(report));',
    count: 1,
    reason: "fake probe, no process and no timer; observes no process start-up side effect",
  },
  {
    file: "packages/model-pools/tests/fakes/probe.test.ts",
    line: "expect(probe.calls[0]?.options).toEqual({ timeoutMs: 5 });",
    count: 1,
    reason: "fake probe records the forwarded options; observes no process start-up side effect",
  },
  {
    file: "packages/mcp-library/tests/adapters/sdk-probe.test.ts",
    line: "{ timeoutMs: 8000 },",
    count: 1,
    reason:
      '"tools/list error -32001 is timeout" spawns a fixture but asserts only the mapped error code; the deadline never expires',
  },
  {
    file: "packages/mcp-library/tests/fakes/fakes.test.ts",
    line: "expect(await p.listTools(spec, { timeoutMs: 5 })).toEqual(",
    count: 1,
    reason: "fake probe, no process; observes no process start-up side effect",
  },
  {
    file: "packages/mcp-library/tests/fakes/fakes.test.ts",
    line: "expect(p.calls).toEqual([{ spec, timeoutMs: 5 }]);",
    count: 1,
    reason: "fake probe records the forwarded options; observes no process start-up side effect",
  },
  {
    file: "tests/web/composition/units-adapters.test.ts",
    line: "timeoutMs: 600_000,",
    count: 1,
    reason:
      'asserts the deadline forwarded to a fake runner while a "timeout" reason passes through; observes no process start-up side effect',
  },
  {
    file: "packages/decider-system-one/tests/server/system-one-client.test.ts",
    line: "const { decider, calls } = setup(() => json(good), 1000, { value: key });",
    count: 1,
    reason:
      "the key is refused before any request, so no deadline is armed; the test asserts zero calls",
  },
  {
    file: "packages/decider-system-one/tests/server/system-one-client.test.ts",
    line: "const { decider } = setup(() => new Response(stalled), 30);",
    count: 2,
    reason:
      "the scripted body never ends, so only the deadline can settle the request; no process is started",
  },
  {
    file: "packages/decider-system-one/tests/server/system-one-client.test.ts",
    line: "const { decider } = setup(() => new Promise<Response>(() => {}), 30);",
    count: 1,
    reason:
      "the scripted transport never answers, so only the deadline can settle the request; no process is started",
  },
  {
    file: "packages/decider-system-one/tests/server/system-one-client.test.ts",
    line: "const { decider } = setup(late, 20);",
    count: 1,
    reason:
      "the response timer is armed after the deadline and is longer (60 ms against 20 ms), so the deadline always fires first; no process is started",
  },
];
