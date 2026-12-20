import type { Reasoned } from "./timer-allow-list";

/** R6 allow-list: timeout tests over a literal deadline that observe no start-up side effect. */
export const DEADLINE_ALLOWED: readonly Reasoned[] = [
  {
    file: "packages/repo-git/src/git-cli/runner.test.ts",
    line: 'const result = await bunCommandRunner(["--version"], { env: {}, timeoutMs: 5000 });',
    count: 1,
    reason:
      "runs `--version` to completion under a generous deadline; no timeout fires and no process start-up side effect is observed",
  },
  {
    file: "packages/repo-git/src/git-cli/runner.test.ts",
    line: "timeoutMs: 100,",
    count: 3,
    reason:
      "asserts only the timeout result of the git runner over a short deadline; observes no process start-up side effect",
  },
  {
    file: "packages/repo-git/src/git-cli/runner.test.ts",
    line: "timeoutMs: 30_000,",
    count: 1,
    reason:
      "generous deadline on a runner call that is not expected to expire; observes no process start-up side effect",
  },
  {
    file: "packages/repo-git/src/verify/runner.test.ts",
    line: 'const slow = await runToEnd(h, { command: "slow", timeoutMs: 10 });',
    count: 1,
    reason:
      "scripted fake harness, no process is spawned; observes no process start-up side effect",
  },
  {
    file: "packages/repo-git/test/verify-runner.e2e.test.ts",
    line: 'const slow = await s.run("sleep 2", { timeoutMs: 200 });',
    count: 1,
    reason:
      "asserts the outcome only, never a pid or other artefact of start-up; observes no process start-up side effect",
  },
  {
    file: "packages/model-pools/src/adapters/provider-catalog.test.ts",
    line: 'const result = await httpProviderModelCatalog({ timeoutMs: 50 }).list(provider(base), "k");',
    count: 1,
    reason:
      "HTTP request to a local server, no process start; observes no process start-up side effect",
  },
  {
    file: "packages/model-pools/src/fakes/probe.test.ts",
    line: 'expect(await probe.check(agentOf("pi"), { timeoutMs: 5 })).toEqual(ok(report));',
    count: 1,
    reason: "fake probe, no process and no timer; observes no process start-up side effect",
  },
  {
    file: "packages/model-pools/src/fakes/probe.test.ts",
    line: "expect(probe.calls[0]?.options).toEqual({ timeoutMs: 5 });",
    count: 1,
    reason: "fake probe records the forwarded options; observes no process start-up side effect",
  },
  {
    file: "packages/mcp-library/src/adapters/sdk-probe.test.ts",
    line: "{ timeoutMs: 8000 },",
    count: 1,
    reason:
      '"tools/list error -32001 is timeout" maps a protocol error code, the deadline never expires; observes no process start-up side effect',
  },
  {
    file: "packages/mcp-library/src/fakes/fakes.test.ts",
    line: "expect(await p.listTools(spec, { timeoutMs: 5 })).toEqual(",
    count: 1,
    reason: "fake probe, no process; observes no process start-up side effect",
  },
  {
    file: "packages/mcp-library/src/fakes/fakes.test.ts",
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
];
