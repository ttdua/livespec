import { afterAll, describe, expect, onTestFinished, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Logger } from "@livespec/contracts";
import { ManualTimers, noopLogger } from "@livespec/contracts/fakes";
import { sdkMcpProbe } from "../../src/adapters/sdk-probe.ts";
import { recordingLogger } from "../server/test-support.ts";

const fixture = (name: string) => join(import.meta.dir, "../fixtures", name);
const dir = mkdtempSync(join(tmpdir(), "sdk-probe-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const stdio = (file: string, env: Record<string, string>) => ({
  transport: "stdio" as const,
  name: "fx",
  command: process.execPath,
  args: [fixture(file)],
  env,
});

/** SIGKILLs `pid` until the system reports that the process is gone. */
async function killAndWait(pid: number): Promise<void> {
  for (;;) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      return;
    }
    await Bun.sleep(25);
  }
}

/** The pid the fixture has written to `file`, when it has written one. */
function pidIn(file: string): number | undefined {
  const body = existsSync(file) ? readFileSync(file, "utf8").trim() : "";
  return /^\d+$/.test(body) ? Number(body) : undefined;
}

/**
 * Probes the silent server, which only SIGKILL ends, under a deadline that runs only when the test
 * runs it. `started` resolves once the child has written its pid and the deadline is armed; the
 * runner's test timeout bounds it. When the test finishes, passed or not, `restore` runs, the probe
 * is made to kill its child and the child is waited for.
 */
function probeSilentServer(pidFile: string, logger: Logger, restore: () => void = () => {}) {
  rmSync(pidFile, { force: true });
  const timers = new ManualTimers();
  const pending = sdkMcpProbe({ logger, timers }).listTools(
    stdio("silent-server.ts", { FIXTURE_PID_FILE: pidFile }),
    { timeoutMs: 600_000 },
  );
  let finished = false;
  onTestFinished(async () => {
    finished = true;
    restore();
    timers.runPending();
    await pending;
    const pid = pidIn(pidFile);
    if (pid !== undefined) await killAndWait(pid);
  });
  const started = async () => {
    while (pidIn(pidFile) === undefined || timers.pending() !== 1) {
      if (finished) throw new Error("start-up signal not observed");
      await Bun.sleep(10);
    }
  };
  return { pending, timers, started };
}

describe("sdkMcpProbe stdio", () => {
  test("Stdio server checked through the SDK probe", async () => {
    const r = await sdkMcpProbe({ logger: noopLogger }).listTools(
      stdio("echo-server.ts", { FIXTURE_TOKEN: "t" }),
      {
        timeoutMs: 8000,
      },
    );
    expect(r).toEqual({ ok: true, value: [{ name: "echo", description: "Echo text" }] });
  });

  test("wrong token is start-failed with stderr tail", async () => {
    const r = await sdkMcpProbe({ logger: noopLogger }).listTools(
      stdio("echo-server.ts", { FIXTURE_TOKEN: "x" }),
      {
        timeoutMs: 8000,
      },
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("start-failed");
      expect(r.error.message).toContain("bad token");
    }
  });

  test("Server that never answers", async () => {
    const pidFile = join(dir, "silent.pid");
    const { pending, timers, started } = probeSilentServer(pidFile, noopLogger);
    await started();
    expect(timers.runPending()).toBe(1);
    const r = await pending;
    expect(r.ok === false && r.error.code).toBe("timeout");
    const pid = Number(readFileSync(pidFile, "utf8"));
    const deadline = Date.now() + 1000;
    let alive = true;
    while (alive && Date.now() < deadline) {
      try {
        process.kill(pid, 0);
        await Bun.sleep(25);
      } catch {
        alive = false;
      }
    }
    expect(alive).toBe(false);
  });

  test("Kill refused", async () => {
    const pidFile = join(dir, "refused.pid");
    const logger = recordingLogger();
    const realKill = process.kill.bind(process);
    const spy = spyOn(process, "kill").mockImplementation((pid, signal) => {
      if (pid === pidIn(pidFile) && signal === "SIGKILL") {
        throw Object.assign(new Error("refused"), { code: "EPERM" });
      }
      return realKill(pid, signal);
    });
    const { pending, timers, started } = probeSilentServer(pidFile, logger, () =>
      spy.mockRestore(),
    );
    await started();
    expect(timers.runPending()).toBe(1);
    const r = await pending;
    expect(r.ok === false && r.error.code).toBe("timeout");
    expect(logger.logs).toEqual([
      {
        level: "warn",
        msg: "mcp probe process not killed",
        fields: { server: "fx", code: "EPERM" },
      },
    ]);
  });

  test.each(["malformed", "rpc-error"])(
    "tools/list failure (%s) is protocol-error",
    async (mode) => {
      const r = await sdkMcpProbe({ logger: noopLogger }).listTools(
        stdio("raw-server.ts", { FIXTURE_MODE: mode }),
        {
          timeoutMs: 8000,
        },
      );
      expect(r.ok === false && r.error.code).toBe("protocol-error");
    },
  );

  test("tools/list error -32001 is timeout", async () => {
    const r = await sdkMcpProbe({ logger: noopLogger }).listTools(
      stdio("raw-server.ts", { FIXTURE_MODE: "timeout-code" }),
      { timeoutMs: 8000 },
    );
    expect(r.ok === false && r.error.code).toBe("timeout");
  });

  test("Command that cannot start", async () => {
    const r = await sdkMcpProbe({ logger: noopLogger }).listTools(
      { transport: "stdio", name: "nx", command: "/nonexistent/mcp-cmd", args: [], env: {} },
      { timeoutMs: 8000 },
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("start-failed");
      expect(r.error.message).toContain("/nonexistent/mcp-cmd");
    }
  });

  test("Daemon variable is not inherited", async () => {
    process.env.LIVESPEC_TELEMETRY_DSN = "http://secret@host/1";
    const envFile = join(dir, "env.json");
    try {
      const r = await sdkMcpProbe({ logger: noopLogger }).listTools(
        stdio("echo-server.ts", { FIXTURE_TOKEN: "t", FIXTURE_ENV_FILE: envFile }),
        { timeoutMs: 8000 },
      );
      expect(r.ok).toBe(true);
    } finally {
      delete process.env.LIVESPEC_TELEMETRY_DSN;
    }
    const env: unknown = JSON.parse(readFileSync(envFile, "utf8"));
    expect(env).toMatchObject({ FIXTURE_TOKEN: "t" });
    expect(env).toHaveProperty("PATH");
    expect(env).not.toHaveProperty("LIVESPEC_TELEMETRY_DSN");
  });
});

describe("sdkMcpProbe http", () => {
  test("lists tools over streamable HTTP with headers", async () => {
    const http = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(req) {
        if (req.headers.get("authorization") !== "Bearer abc") {
          return new Response("denied", { status: 401 });
        }
        const server = new McpServer({ name: "h", version: "1.0.0" });
        server.registerTool("ping", { description: "Ping" }, () => ({ content: [] }));
        const transport = new WebStandardStreamableHTTPServerTransport({
          enableJsonResponse: true,
        });
        await server.connect(transport);
        return transport.handleRequest(req);
      },
    });
    try {
      const r = await sdkMcpProbe({ logger: noopLogger }).listTools(
        {
          transport: "http",
          name: "h",
          url: `http://127.0.0.1:${http.port}/mcp`,
          headers: { Authorization: "Bearer abc" },
        },
        { timeoutMs: 8000 },
      );
      expect(r).toEqual({ ok: true, value: [{ name: "ping", description: "Ping" }] });
    } finally {
      await http.stop(true);
    }
  });

  test("HTTP 401 is start-failed", async () => {
    const http = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: () => new Response("denied", { status: 401 }),
    });
    try {
      const r = await sdkMcpProbe({ logger: noopLogger }).listTools(
        { transport: "http", name: "h", url: `http://127.0.0.1:${http.port}/mcp`, headers: {} },
        { timeoutMs: 8000 },
      );
      expect(r.ok === false && r.error.code).toBe("start-failed");
    } finally {
      await http.stop(true);
    }
  });
});
