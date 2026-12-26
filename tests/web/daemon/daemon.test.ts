import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigError, type AppConfig } from "@livespec/config";
import { testAppConfig, type DeepPartial } from "@livespec/config/testing";
import {
  runDaemon,
  type DaemonDeps,
  type RunningServer,
} from "../../../apps/web/src/lib/server/daemon/daemon.ts";
import type { FetchHandler } from "../../../apps/web/src/lib/server/daemon/guard.ts";
import {
  DisposeOnlyScope,
  defined,
  parseRecord,
  stubServer,
  trackTimers,
} from "../support/helpers.ts";
import type { Scope } from "@livespec/di";
import { createRegistry } from "../../../apps/web/src/lib/server/daemon/shutdown.ts";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "livespec-daemon-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const instanceFile = () => join(dir, "instance.json");
/** A folder in its place makes reading the file fail with `EISDIR`. */
const replaceInstanceFileByFolder = () => {
  rmSync(instanceFile());
  mkdirSync(instanceFile());
};
const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  );

const fakeScope = (onDispose: () => void): Scope => new DisposeOnlyScope(onDispose);

const fakeServer = (port: number | undefined, stops: (boolean | undefined)[]): RunningServer => ({
  port,
  stop: async (force?: boolean) => void stops.push(force),
});

function setup(
  over: Partial<DaemonDeps> & {
    busy?: number[];
    config?: DeepPartial<AppConfig>;
  } = {},
) {
  const { config, busy = [], ...depOver } = over;
  const calls: {
    serve: number[];
    spawn: string[][];
    out: string[];
    err: string[];
    exit: number[];
    stops: (boolean | undefined)[];
    order: string[];
    origins: string[];
    listening: { app: Scope; origin: string }[];
    compose: number;
    dispose: number;
  } = {
    serve: [],
    spawn: [],
    out: [],
    err: [],
    exit: [],
    stops: [],
    order: [],
    origins: [],
    listening: [],
    compose: 0,
    dispose: 0,
  };
  const signals: Record<string, () => void> = {};
  let onExit: (code: number) => void = () => {};
  // Resolves on the first exit call; shutdown runs asynchronously after a signal.
  const exited = new Promise<number>((resolve) => (onExit = resolve));
  let fetchFn: FetchHandler | undefined;
  const deps: DaemonDeps = {
    loadConfig: async () =>
      testAppConfig({
        ...config,
        dataDir: dir,
        server: { browser: "xdg-open", ...config?.server },
      }),
    pid: process.pid,
    handler: () => new Response("app"),
    setOrigin: (origin) => {
      calls.order.push("origin");
      calls.origins.push(origin);
    },
    onListening: (app, origin) => {
      calls.order.push("listening");
      calls.listening.push({ app, origin });
    },
    serve: (port, fetch) => {
      calls.order.push("serve");
      calls.serve.push(port);
      if (busy.includes(port)) throw Object.assign(new Error("in use"), { code: "EADDRINUSE" });
      fetchFn = fetch;
      return fakeServer(port, calls.stops);
    },
    spawn: (cmd, args) => {
      calls.spawn.push([cmd, ...args]);
      return { on() {}, unref() {} };
    },
    isAlive: () => true,
    probe: async () => true,
    exit: (c) => {
      calls.exit.push(c);
      onExit(c);
    },
    out: (m) => {
      calls.order.push("out");
      calls.out.push(m);
    },
    err: (m) => void calls.err.push(m),
    onSignal: (s, cb) => {
      calls.order.push("signal");
      signals[s] = cb;
    },
    compose: async () => {
      calls.order.push("compose");
      calls.compose += 1;
      return fakeScope(() => void (calls.dispose += 1));
    },
    registry: createRegistry(),
    ...depOver,
  };
  const signal = (name: string) => defined(signals[name], `${name} handler`)();
  const fetchApp = (request: Request) => defined(fetchFn, "fetch handler")(request, stubServer());
  return { deps, calls, signal, exited, fetchFn: () => fetchApp };
}

const URL_RE = /^http:\/\/127\.0\.0\.1:4317\/$/;

describe("runDaemon", () => {
  test("fresh start listens, records, opens browser", async () => {
    const t = setup();
    await runDaemon(t.deps);
    expect(t.calls.out[0]).toBe("Listening on http://127.0.0.1:4317/");
    expect(t.calls.spawn).toHaveLength(1);
    const url = defined(defined(t.calls.spawn[0])[1]);
    expect(url).toBe("http://127.0.0.1:4317/");
    const rec = parseRecord(await readFile(instanceFile(), "utf8"));
    expect(rec).toEqual({ pid: process.pid, port: 4317 });
    const res = await t.fetchFn()(
      new Request("http://127.0.0.1:4317/", { headers: { host: "127.0.0.1:4317" } }),
    );
    expect(res.status).toBe(200);
  });

  test("open=false prints the app URL, no spawn", async () => {
    const t = setup({ config: { server: { open: false } } });
    await runDaemon(t.deps);
    expect(t.calls.spawn).toHaveLength(0);
    expect(t.calls.out.some((m) => URL_RE.test(m))).toBe(true);
  });

  test("fresh start sets the loopback origin before printing", async () => {
    const t = setup({ config: { server: { open: false, port: 4400 } } });
    await runDaemon(t.deps);
    expect(t.calls.origins).toEqual(["http://127.0.0.1:4400"]);
    expect(t.calls.order.indexOf("origin")).toBeLessThan(t.calls.order.indexOf("out"));
  });

  test("onListening receives the origin after listen, and a throwing callback does not stop startup", async () => {
    const t = setup({ config: { server: { open: false, port: 4400 } } });
    await runDaemon(t.deps);
    expect(t.calls.listening.map((l) => l.origin)).toEqual(["http://127.0.0.1:4400"]);
    expect(t.calls.listening[0]?.app).toBeInstanceOf(DisposeOnlyScope);
    expect(t.calls.order.indexOf("origin")).toBeLessThan(t.calls.order.indexOf("listening"));
    expect(t.calls.order.indexOf("listening")).toBeLessThan(t.calls.order.indexOf("out"));
    // The first run recorded its instance; a second fresh start needs it gone.
    await rm(instanceFile(), { force: true });

    const failing = setup({
      config: { server: { open: false, port: 4400 } },
      onListening: () => {
        throw new Error("recovery boom");
      },
    });
    await runDaemon(failing.deps);
    expect(failing.calls.exit).toEqual([]);
    expect(failing.calls.out).toContain("Listening on http://127.0.0.1:4400/");
    expect(failing.calls.err.some((m) => m.includes("recovery boom"))).toBe(true);
    expect(parseRecord(await readFile(instanceFile(), "utf8"))).toEqual({
      pid: process.pid,
      port: 4400,
    });
  });

  test("second launch does not set the origin", async () => {
    await Bun.write(instanceFile(), JSON.stringify({ pid: 1, port: 4400 }));
    const t = setup();
    await runDaemon(t.deps);
    expect(t.calls.origins).toEqual([]);
  });

  test("serve failure does not set the origin", async () => {
    const t = setup({ config: { server: { port: 4400 } }, busy: [4400] });
    await runDaemon(t.deps);
    expect(t.calls.origins).toEqual([]);
  });

  test("running instance: no serve, open its URL, exit 0", async () => {
    await Bun.write(instanceFile(), JSON.stringify({ pid: 1, port: 4400 }));
    const t = setup();
    await runDaemon(t.deps);
    expect(t.calls.serve).toHaveLength(0);
    expect(defined(t.calls.spawn[0])[1]).toBe("http://127.0.0.1:4400/");
    expect(t.calls.exit).toEqual([0]);
  });

  test("running instance with open=false port=9 prints URL", async () => {
    await Bun.write(instanceFile(), JSON.stringify({ pid: 1, port: 4400 }));
    const t = setup({ config: { server: { open: false, port: 9 } } });
    await runDaemon(t.deps);
    expect(t.calls.spawn).toHaveLength(0);
    expect(t.calls.out).toContain("http://127.0.0.1:4400/");
    expect(t.calls.exit).toEqual([0]);
  });

  test("config error → exit 2", async () => {
    const t = setup({
      loadConfig: async () => {
        throw new ConfigError([{ source: "argv", path: "", message: "Unknown option '--bogus'" }]);
      },
    });
    await runDaemon(t.deps);
    expect(t.calls.err.join("\n")).toContain("--bogus");
    expect(t.calls.exit).toEqual([2]);
    expect(t.calls.serve).toHaveLength(0);
  });

  test("loadConfig other error → exit 1", async () => {
    const t = setup({
      loadConfig: async () => {
        throw new Error("disk on fire");
      },
    });
    await runDaemon(t.deps);
    expect(t.calls.err.join("\n")).toContain("disk on fire");
    expect(t.calls.exit).toEqual([1]);
    expect(t.calls.serve).toHaveLength(0);
  });

  test("serve failure for requested port → exit 1, instance released", async () => {
    const t = setup({ config: { server: { port: 4400 } }, busy: [4400] });
    await runDaemon(t.deps);
    expect(t.calls.err.join("\n")).toContain("4400");
    expect(t.calls.exit).toEqual([1]);
    expect(await exists(instanceFile())).toBe(false);
  });

  test("busy default port → exit 1 naming 4317", async () => {
    const t = setup({ busy: [4317] });
    await runDaemon(t.deps);
    expect(t.calls.err.join("\n")).toContain("4317");
    expect(t.calls.exit).toEqual([1]);
    expect(t.calls.serve).toEqual([4317]);
    expect(await exists(instanceFile())).toBe(false);
  });

  test("acquire failure → exit 1 with message", async () => {
    await Bun.write(instanceFile(), JSON.stringify({ pid: 1, port: null }));
    const t = setup({ instanceWaitMs: 50 });
    await runDaemon(t.deps);
    expect(t.calls.err.join("\n")).toContain("Another livespec instance");
    expect(t.calls.exit).toEqual([1]);
    expect(t.calls.serve).toHaveLength(0);
  });

  test("signal handlers registered before first serve", async () => {
    const t = setup();
    await runDaemon(t.deps);
    expect(t.calls.order.indexOf("signal")).toBeLessThan(t.calls.order.indexOf("serve"));
  });

  test("server without port → stop(true), release, exit 1", async () => {
    const t = setup({
      serve: () => fakeServer(undefined, t.calls.stops),
    });
    await runDaemon(t.deps);
    expect(t.calls.stops).toContain(true);
    expect(t.calls.exit).toEqual([1]);
    expect(await exists(instanceFile())).toBe(false);
  });

  test("guard uses the port returned by serve", async () => {
    const t = setup({ config: { server: { port: 5555 } } });
    await runDaemon(t.deps);
    const ok = await t.fetchFn()(
      new Request("http://127.0.0.1:5555/x", { headers: { host: "127.0.0.1:5555" } }),
    );
    expect(ok.status).toBe(200);
    const denied = await t.fetchFn()(
      new Request("http://127.0.0.1:4317/x", { headers: { host: "127.0.0.1:4317" } }),
    );
    expect(denied.status).toBe(403);
  });

  test("a stream through the guard gets heartbeats", async () => {
    // Shrinks the 15 s heartbeat interval so the test does not wait for it.
    const timers = trackTimers({ delay: (ms) => (ms === 15_000 ? 20 : ms), track: () => false });
    const stream = new ReadableStream<Uint8Array>();
    const t = setup({
      timers,
      handler: () => new Response(stream, { headers: { "content-type": "text/event-stream" } }),
    });
    await runDaemon(t.deps);
    const res = await t.fetchFn()(
      new Request("http://127.0.0.1:4317/live", { headers: { host: "127.0.0.1:4317" } }),
    );
    expect(res.body).not.toBe(stream);
    const reader = defined(res.body).getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe(": heartbeat\n\n");
    await reader.cancel();
  });

  test("SIGTERM runs hooks, removes instance file, exit 0", async () => {
    const registry = createRegistry();
    const ran: string[] = [];
    registry.add("h", () => void ran.push("h"));
    const t = setup({ registry });
    await runDaemon(t.deps);
    t.signal("SIGTERM");
    await t.exited;
    expect(ran).toEqual(["h"]);
    expect(await exists(instanceFile())).toBe(false);
    expect(t.calls.exit).toEqual([0]);
  });

  test("record failure stops the server, releases, exit 1", async () => {
    const t = setup();
    const base = t.deps.serve;
    t.deps.serve = (port, fetch) => {
      // Make the final rename fail: instance.json becomes a directory.
      replaceInstanceFileByFolder();
      return base(port, fetch);
    };
    await runDaemon(t.deps);
    expect(t.calls.stops).toContain(true);
    expect(t.calls.exit).toEqual([1]);
    expect(t.calls.out).toHaveLength(0);
  });

  test("Server cannot be stopped", async () => {
    const t = setup({
      serve: (port) => ({
        port,
        stop: async () => {
          throw new Error("stop refused");
        },
      }),
      setOrigin: () => {
        throw new Error("E");
      },
      compose: async () =>
        fakeScope(() => {
          throw new Error("dispose refused");
        }),
    });
    await runDaemon(t.deps);
    expect(t.calls.err).toEqual([
      "livespec: clean-up failed: server: stop refused",
      "livespec: clean-up failed: app container: dispose refused",
      "E",
    ]);
    expect(await exists(instanceFile())).toBe(false);
    expect(t.calls.exit).toEqual([1]);
  });

  test("Instance file cannot be read", async () => {
    const t = setup({
      serve: () => {
        replaceInstanceFileByFolder();
        throw new Error("E");
      },
    });
    await runDaemon(t.deps);
    expect(t.calls.err).toHaveLength(2);
    expect(t.calls.err[0]).toStartWith("livespec: clean-up failed: instance file: EISDIR");
    expect(t.calls.err[1]).toBe("E");
    expect(t.calls.exit).toEqual([1]);
  });

  test("Instance file cannot be read at shutdown", async () => {
    const t = setup();
    await runDaemon(t.deps);
    replaceInstanceFileByFolder();
    t.signal("SIGTERM");
    await t.exited;
    expect(t.calls.err).toHaveLength(1);
    expect(t.calls.err[0]).toStartWith("Shutdown cleanup failed: EISDIR");
    expect(t.calls.exit).toEqual([0]);
  });

  test.skipIf(process.getuid?.() === 0)(
    "Takeover lock cannot be read: reported and the launch goes on",
    async () => {
      await Bun.write(instanceFile(), JSON.stringify({ pid: 1, port: 4400 }));
      let umask: number | undefined;
      const t = setup({
        // Runs just before the takeover: the lock is then created without read permission.
        isAlive: () => {
          umask ??= process.umask(0o400);
          return false;
        },
      });
      try {
        await runDaemon(t.deps);
      } finally {
        if (umask !== undefined) process.umask(umask);
      }
      expect(t.calls.err).toHaveLength(1);
      expect(t.calls.err[0]).toStartWith("livespec: clean-up failed: takeover lock: EACCES");
      expect(t.calls.out).toContain("Listening on http://127.0.0.1:4317/");
      expect(t.calls.exit).toEqual([]);
    },
  );

  test("signal during start-up releases the instance and exits 0", async () => {
    const t = setup();
    const base = t.deps.serve;
    t.deps.serve = (port, fetch) => {
      t.signal("SIGTERM");
      return base(port, fetch);
    };
    await runDaemon(t.deps);
    await t.exited;
    expect(t.calls.exit[0]).toBe(0);
    expect(t.calls.stops).toContain(true);
    expect(t.calls.out).toHaveLength(0);
    expect(await exists(instanceFile())).toBe(false);
  });

  test("signal while recording prints nothing and opens no browser", async () => {
    const t = setup();
    let reads = 0;
    t.deps.serve = () => ({
      get port() {
        reads += 1;
        // Second read binds the port, after the early `stopping` check and before `record`.
        if (reads === 2) t.signal("SIGTERM");
        return 5555;
      },
      stop: async (force?: boolean) => void t.calls.stops.push(force),
    });
    await runDaemon(t.deps);
    await t.exited;
    expect(t.calls.out).toHaveLength(0);
    expect(t.calls.spawn).toHaveLength(0);
    expect(t.calls.exit[0]).toBe(0);
  });

  test("composes after acquire and before serve", async () => {
    const t = setup();
    let fileExisted = false;
    const base = t.deps.compose;
    t.deps.compose = async (c) => {
      fileExisted = await exists(instanceFile());
      return base(c);
    };
    await runDaemon(t.deps);
    expect(t.calls.order.indexOf("compose")).toBeGreaterThanOrEqual(0);
    expect(t.calls.order.indexOf("compose")).toBeLessThan(t.calls.order.indexOf("serve"));
    expect(fileExisted).toBe(true);
  });

  test("second launch does not compose", async () => {
    await Bun.write(instanceFile(), JSON.stringify({ pid: 1, port: 4400 }));
    const t = setup();
    await runDaemon(t.deps);
    expect(t.calls.compose).toBe(0);
    expect(t.calls.exit).toEqual([0]);
  });

  test("compose failure → exit 1, instance released, no serve", async () => {
    const t = setup({
      compose: async () => {
        throw new Error("compose boom");
      },
    });
    await runDaemon(t.deps);
    expect(t.calls.err.join("\n")).toContain("compose boom");
    expect(t.calls.exit).toEqual([1]);
    expect(await exists(instanceFile())).toBe(false);
    expect(t.calls.serve).toHaveLength(0);
  });

  test("SIGTERM disposes the container after hooks", async () => {
    const registry = createRegistry();
    const t = setup({ registry });
    registry.add("h", () => void t.calls.order.push("hook"));
    t.deps.compose = async () =>
      fakeScope(() => {
        t.calls.order.push("dispose");
        t.calls.dispose += 1;
      });
    await runDaemon(t.deps);
    t.signal("SIGTERM");
    await t.exited;
    expect(t.calls.order.indexOf("hook")).toBeLessThan(t.calls.order.indexOf("dispose"));
    expect(t.calls.dispose).toBe(1);
    expect(t.calls.exit).toEqual([0]);
  });

  test("signal during compose disposes the new container", async () => {
    const t = setup();
    t.deps.compose = async () => {
      t.signal("SIGTERM");
      await Bun.sleep(5);
      return fakeScope(() => void (t.calls.dispose += 1));
    };
    await runDaemon(t.deps);
    await t.exited;
    expect(t.calls.dispose).toBe(1);
    expect(t.calls.serve).toHaveLength(0);
    expect(await exists(instanceFile())).toBe(false);
    expect(t.calls.exit).toEqual([0]);
  });

  test("listen failure after compose disposes the container", async () => {
    const t = setup({ config: { server: { port: 4400 } }, busy: [4400] });
    await runDaemon(t.deps);
    expect(t.calls.dispose).toBe(1);
    expect(await exists(instanceFile())).toBe(false);
    expect(t.calls.exit).toEqual([1]);
  });
});
