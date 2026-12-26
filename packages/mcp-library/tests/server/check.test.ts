import { afterEach, describe, expect, test } from "bun:test";
import { domainError, err, ok } from "@livespec/contracts";
import { ManualTimers, noopLogger } from "@livespec/contracts/fakes";
import { join } from "node:path";
import type { VariableResolution } from "../../src/domain/values.ts";
import type { McpProbe } from "../../src/ports.ts";
import { createMcpLibrary } from "../../src/server/mcp-library.ts";
import { sdkMcpProbe } from "../../src/adapters/sdk-probe.ts";
import { buildLibrary, recordingLogger, stdioServer, type Built } from "./test-support.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});
async function setup(over: Parameters<typeof buildLibrary>[0] = {}): Promise<Built> {
  const b = await buildLibrary(over);
  cleanups.push(() => b.dispose());
  return b;
}
const fixture = (name: string) => join(import.meta.dir, "../fixtures", name);

describe("check", () => {
  test("A definition updated during the probe leaves no stale check", async () => {
    const { library, deps } = await setup();
    await library.addServer(stdioServer("docs"));
    const racing: McpProbe = {
      async listTools() {
        await library.updateServer({ ...stdioServer("docs"), variables: ["NEW_VAR"] });
        return ok([{ name: "old", description: "" }]);
      },
    };
    const racer = createMcpLibrary({ ...deps, probe: racing });
    const r = await racer.checkServer("docs");
    expect(r.ok && r.value.outcome).toBe("ok");
    expect((await library.listServers())[0]?.check).toBeNull();
  });

  test("concurrent checks of one server both store", async () => {
    const { library, deps } = await setup();
    await library.addServer(stdioServer("docs"));
    let calls = 0;
    let racer: ReturnType<typeof createMcpLibrary>;
    const nested: McpProbe = {
      async listTools() {
        calls += 1;
        if (calls === 1) {
          const inner = await racer.checkServer("docs");
          expect(inner.ok).toBe(true);
          return ok([{ name: "first", description: "" }]);
        }
        return ok([{ name: "second", description: "" }]);
      },
    };
    racer = createMcpLibrary({ ...deps, probe: nested });
    const r = await racer.checkServer("docs");
    expect(r.ok && r.value.tools.map((t) => t.name)).toEqual(["first"]);
    expect((await library.listServers())[0]?.check?.tools.map((t) => t.name)).toEqual(["first"]);
  });

  test("Check lists tools", async () => {
    const { library, probe, clock } = await setup();
    await library.addServer(stdioServer("docs"));
    probe.script("docs", ok([{ name: "search", description: "Find" }]));
    const r = await library.checkServer("docs");
    expect(r).toEqual(
      ok({
        outcome: "ok",
        message: "",
        missing: [],
        variables: [],
        tools: [{ name: "search", description: "Find" }],
        checkedAt: clock.now().toISOString(),
      }),
    );
    expect((await library.listServers())[0]?.check).toEqual(r.ok ? r.value : null);
  });

  test("Missing variable", async () => {
    const { library, probe } = await setup();
    await library.addServer(stdioServer("docs", ["DOCS_TOKEN", "DOCS_URL"]));
    const r = await library.checkServer("docs");
    expect(r.ok && r.value.outcome).toBe("missing-variable");
    expect(r.ok && r.value.missing).toEqual(["DOCS_TOKEN", "DOCS_URL"]);
    expect(r.ok && r.value.variables).toEqual([
      { name: "DOCS_TOKEN", resolution: "missing" },
      { name: "DOCS_URL", resolution: "missing" },
    ]);
    expect(r.ok && r.value.tools).toEqual([]);
    expect(probe.calls).toEqual([]);
  });

  test("Check records variable resolutions", async () => {
    const { library, probe } = await setup({
      values: { DOCS_TOKEN: "t", DOCS_URL: { value: "u", origin: "keychain" } },
    });
    await library.addServer(stdioServer("docs", ["DOCS_TOKEN", "DOCS_URL"]));
    probe.script("docs", ok([]));
    const r = await library.checkServer("docs");
    const expected: VariableResolution[] = [
      { name: "DOCS_TOKEN", resolution: "environment" },
      { name: "DOCS_URL", resolution: "keychain" },
    ];
    expect(r.ok && r.value.variables).toEqual(expected);
    expect((await library.listServers())[0]?.check?.variables).toEqual(expected);
  });

  test("A failed probe still records resolutions", async () => {
    const { library, probe } = await setup({ values: { DOCS_TOKEN: "t" } });
    await library.addServer(stdioServer("docs", ["DOCS_TOKEN"]));
    probe.script("docs", err(domainError("timeout", "slow")));
    const r = await library.checkServer("docs");
    expect(r.ok && r.value.variables).toEqual([{ name: "DOCS_TOKEN", resolution: "environment" }]);
  });

  test("Probe receives the resolved spec and the default timeout", async () => {
    const { library, probe } = await setup({ values: { DOCS_TOKEN: "abc" } });
    await library.addServer(stdioServer("docs", ["DOCS_TOKEN"]));
    probe.script("docs", ok([]));
    await library.checkServer("docs");
    expect(probe.calls).toEqual([
      {
        spec: {
          transport: "stdio",
          name: "docs",
          command: "/usr/bin/docs",
          args: [],
          env: { DOCS_TOKEN: "abc" },
        },
        timeoutMs: 15000,
      },
    ]);
  });

  test("Timeout is configurable", async () => {
    const { library, probe } = await setup({ checkTimeoutMs: 42 });
    await library.addServer(stdioServer("docs"));
    probe.script("docs", ok([]));
    await library.checkServer("docs");
    expect(probe.calls[0]?.timeoutMs).toBe(42);
  });

  test("Value in server output is masked, failure stores no tools and logs a warn", async () => {
    const logger = recordingLogger();
    const { library, probe } = await setup({ values: { DOCS_TOKEN: "s3cret-value" }, logger });
    await library.addServer(stdioServer("docs", ["DOCS_TOKEN"]));
    probe.script("docs", err(domainError("start-failed", "bad token s3cret-value")));
    const r = await library.checkServer("docs");
    expect(r.ok && r.value.outcome).toBe("start-failed");
    expect(r.ok && r.value.message).toBe("bad token ***");
    expect(r.ok && r.value.tools).toEqual([]);
    const warns = logger.logs.filter((l) => l.level === "warn");
    expect(warns).toHaveLength(1);
    expect(warns[0]?.fields).toEqual({ server: "docs", outcome: "start-failed" });
  });

  test("Tool descriptions are masked", async () => {
    const { library, probe } = await setup({ values: { DOCS_TOKEN: "s3cret-value" } });
    await library.addServer(stdioServer("docs", ["DOCS_TOKEN"]));
    probe.script("docs", ok([{ name: "t", description: "uses s3cret-value" }]));
    const r = await library.checkServer("docs");
    expect(r.ok && r.value.tools).toEqual([{ name: "t", description: "uses ***" }]);
  });

  test("Unknown server is refused", async () => {
    const { library } = await setup();
    const r = await library.checkServer("nope");
    expect(!r.ok && r.error.code).toBe("server-not-found");
  });

  test("checks through the SDK probe", async () => {
    const slow = await setup({
      probe: sdkMcpProbe({ logger: noopLogger, timers: new ManualTimers() }),
      values: { FIXTURE_TOKEN: "t" },
    });
    const { library } = slow;
    const quick = createMcpLibrary({
      ...slow.deps,
      probe: sdkMcpProbe({ logger: noopLogger }),
      checkTimeoutMs: 200,
    });
    const bun = process.execPath;
    const stdio = (file: string, variables: string[]) => ({
      kind: "stdio" as const,
      command: bun,
      args: [fixture(file)],
      variables,
    });
    const add = (name: string, command: string, args: string[], variables: string[]) =>
      library.addServer({ name, transport: { kind: "stdio", command, args }, variables });
    const echo = stdio("echo-server.ts", ["FIXTURE_TOKEN"]);
    await add("echo", echo.command, echo.args, echo.variables);
    await add("silent", bun, [fixture("silent-server.ts")], []);
    await add("gone", "/nonexistent/mcp-cmd", [], []);
    for (const n of ["echo", "gone"]) await library.checkServer(n);
    await quick.checkServer("silent");
    const by = new Map((await library.listServers()).map((s) => [s.name, s.check]));
    expect(by.get("echo")?.outcome).toBe("ok");
    expect(by.get("echo")?.tools.map((t) => t.name)).toEqual(["echo"]);
    expect(by.get("silent")?.outcome).toBe("timeout");
    expect(by.get("gone")?.outcome).toBe("start-failed");
    expect(by.get("gone")?.message).toContain("/nonexistent/mcp-cmd");
  });
});
