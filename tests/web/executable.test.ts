import { afterAll, afterEach, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { bodyOf, parseRecord } from "./support/helpers.ts";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { networkInterfaces, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { kitHash } from "../../apps/web/remote-files-plugin.ts";
import { ROOT } from "../repo/helpers";
import { itemsOf, startFakeIngest } from "../support/fake-ingest.ts";
import { copyPreparedServer } from "../support/web-binary.ts";

setDefaultTimeout(30_000);

const FIXTURES = resolve(import.meta.dir, "fixtures");
const RECORD_BROWSER = join(FIXTURES, "record-browser.sh");
const FAIL_BROWSER = join(FIXTURES, "fail-browser.sh");
const LISTENING = /Listening on (http:\/\/127\.0\.0\.1:(\d+)\/)/;

let dir = "";
const running: Bun.Subprocess[] = [];
const scratch: string[] = [];

beforeAll(async () => {
  dir = await copyPreparedServer("livespec-web-");
});

afterEach(async () => {
  for (const proc of running.splice(0)) {
    proc.kill("SIGKILL");
    await proc.exited;
  }
});

afterAll(async () => {
  for (const path of scratch.splice(0)) await rm(path, { recursive: true, force: true });
  if (dir) await rm(dir, { recursive: true, force: true });
});

async function tempDir(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "livespec-data-"));
  scratch.push(path);
  return path;
}

interface Launch {
  args?: string[];
  env?: Record<string, string>;
  dataDir?: string;
  /** Working directory of the server (default: the directory holding the binary). */
  cwd?: string;
  /** Inject a free `LIVESPEC_PORT` unless the launch picks its own port (default true). */
  autoPort?: boolean;
}

async function spawnServer({
  args = [],
  env = {},
  dataDir,
  cwd = dir,
  autoPort = true,
}: Launch = {}) {
  const ownPort = args.includes("--port") || "LIVESPEC_PORT" in env;
  const portEnv = autoPort && !ownPort ? { LIVESPEC_PORT: String(freePort()) } : {};
  const data = dataDir ?? (await tempDir());
  const proc = Bun.spawn([join(dir, "server"), ...args], {
    cwd,
    env: {
      PATH: process.env.PATH ?? "",
      LIVESPEC_DATA_DIR: data,
      LIVESPEC_BROWSER: RECORD_BROWSER,
      LIVESPEC_BROWSER_LOG: join(data, "browser.log"),
      ...portEnv,
      ...env,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  running.push(proc);
  const capture = { stdout: "", stderr: "" };
  const drains = (["stdout", "stderr"] as const).map(async (name) => {
    const decoder = new TextDecoder();
    for await (const chunk of proc[name]) capture[name] += decoder.decode(chunk, { stream: true });
  });
  /** Resolves once both output streams have ended (after process exit). */
  const drained = async () => {
    await Promise.all(drains);
  };
  return { proc, data, capture, drained };
}

type Started = {
  proc: Bun.Subprocess;
  data: string;
  capture: { stdout: string; stderr: string };
  url: string;
  port: number;
  output: () => Promise<string>;
  appUrl: () => Promise<string>;
};

async function start(launch: Launch = {}, retry = true): Promise<Started> {
  const { proc, data, capture } = await spawnServer(launch);
  const deadline = Date.now() + 25_000;
  let match = LISTENING.exec(capture.stdout);
  while (!match) {
    if (proc.exitCode !== null) {
      await Bun.sleep(50);
      // freePort() can race with parallel test files; retry once with a new port.
      if (retry && launch.autoPort !== false && capture.stderr.includes("already in use")) {
        return start(launch, false);
      }
    }
    if (Date.now() > deadline || proc.exitCode !== null) {
      throw new Error(`server did not start:\n${capture.stdout}\n${capture.stderr}`);
    }
    await Bun.sleep(20);
    match = LISTENING.exec(capture.stdout);
  }
  const base = match[1] ?? "";
  const port = Number(match[2]);
  const appUrl = async () => {
    const line = new RegExp(`^http://127\\.0\\.0\\.1:${port}/$`, "m");
    for (let i = 0; i < 100; i++) {
      const found = line.exec(capture.stdout)?.[0];
      if (found !== undefined) return found;
      await Bun.sleep(20);
    }
    throw new Error(`no app URL in output:\n${capture.stdout}`);
  };
  const output = async () => {
    await Bun.sleep(200);
    return capture.stdout;
  };
  return { proc, data, capture, url: base, port, output, appUrl };
}

async function expectStartupFailure(launch: Launch) {
  const { proc, capture } = await spawnServer(launch);
  const code = await Promise.race([proc.exited, Bun.sleep(5_000).then(() => "timeout" as const)]);
  expect(code).not.toBe("timeout");
  expect(code).not.toBe(0);
  await Bun.sleep(50);
  return { code, stderr: capture.stderr };
}

function freePort(): number {
  const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const { port } = probe;
  void probe.stop(true);
  if (port === undefined) throw new Error("no free port");
  return port;
}

function canHold4317(): boolean {
  try {
    Bun.serve({ hostname: "127.0.0.1", port: 4317, fetch: () => new Response() })
      .stop(true)
      .catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}

function nonLoopbackIPv4(): string | undefined {
  for (const list of Object.values(networkInterfaces())) {
    for (const info of list ?? [])
      if (info.family === "IPv4" && !info.internal) return info.address;
  }
  return undefined;
}

/** Sends one raw HTTP/1.1 request to 127.0.0.1 with an arbitrary Host; returns status line and headers. */
async function rawRequest(
  port: number,
  host: string,
  { method = "GET", path = "/_livespec/health" } = {},
): Promise<string> {
  let received = "";
  const done = Promise.withResolvers<void>();
  const socket = await Bun.connect({
    hostname: "127.0.0.1",
    port,
    socket: {
      open(s) {
        s.write(
          `${method} ${path} HTTP/1.1\r\nHost: ${host}\r\nContent-Type: application/json\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`,
        );
      },
      data(_s, chunk) {
        received += chunk.toString();
      },
      close: () => done.resolve(),
      error: () => done.resolve(),
    },
  });
  await Promise.race([done.promise, Bun.sleep(5_000)]);
  socket.end();
  return received.split("\r\n\r\n")[0] ?? "";
}

const statusLine = (head: string): string => head.split("\r\n")[0] ?? "";

test("serves on the requested port", async () => {
  const chosen = freePort();
  const { port, output } = await start({
    args: ["--no-open", "--port", String(chosen)],
    env: { LIVESPEC_UNKNOWN_SETTING: "1" },
  });

  expect(port).toBe(chosen);
  expect((await output()).match(/Listening on/g)).toHaveLength(1);

  const response = await fetch(`http://127.0.0.1:${port}/`);
  expect(response.status).toBe(200);
  expect(await response.text()).toContain("Add project");
});

test("a .env in the working directory is ignored", async () => {
  const cwd = await tempDir();
  // A level the app refuses: start-up fails if the file is loaded.
  await writeFile(join(cwd, ".env"), "LIVESPEC_LOG_LEVEL=verbose\n");

  // No `--port`: `spawnServer` picks one, so the retry in `start` gets a new one.
  const { port } = await start({ args: ["--no-open"], cwd });

  const response = await fetch(`http://127.0.0.1:${port}/_livespec/health`);
  expect(response.status).toBe(200);
});

test("a bunfig.toml in the working directory is ignored", async () => {
  const cwd = await tempDir();
  const marker = join(cwd, "preloaded");
  await writeFile(join(cwd, "preload.js"), `await Bun.write(${JSON.stringify(marker)}, "");\n`);
  await writeFile(join(cwd, "bunfig.toml"), 'preload = ["./preload.js"]\n');

  await start({ args: ["--no-open"], cwd });

  expect(await Bun.file(marker).exists()).toBe(false);
});

test("serves embedded immutable assets", async () => {
  const { url } = await start({ args: ["--no-open"] });
  const html = await (await fetch(url)).text();
  const asset = /\/_app\/immutable\/[^"'\s)]+/.exec(html)?.[0];
  expect(asset).toBeDefined();

  const response = await fetch(new URL(asset ?? "", url));
  expect(response.status).toBe(200);
  expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0);
});

test("health route is open", async () => {
  const { url } = await start({ args: ["--no-open"] });
  const response = await fetch(new URL("/_livespec/health", url));
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("ok");
});

test("SIGTERM stops the server and removes the instance file", async () => {
  const { proc, url, data } = await start({ args: ["--no-open"] });
  expect(await Bun.file(join(data, "instance.json")).exists()).toBe(true);
  proc.kill("SIGTERM");
  expect(await proc.exited).toBe(0);
  await expect(fetch(url)).rejects.toThrow();
  expect(await Bun.file(join(data, "instance.json")).exists()).toBe(false);
});

test.skipIf(!canHold4317())("listens on 4317 by default", async () => {
  const { port } = await start({ args: ["--no-open"], autoPort: false });
  expect(port).toBe(4317);
});

test.skipIf(!canHold4317())("a busy default port is fatal", async () => {
  const holder = Bun.serve({ hostname: "127.0.0.1", port: 4317, fetch: () => new Response() });
  try {
    const { stderr } = await expectStartupFailure({ args: ["--no-open"], autoPort: false });
    expect(stderr).toContain("4317");
  } finally {
    await holder.stop(true);
  }
});

test("fails when the requested port is taken", async () => {
  const holder = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  try {
    const { stderr } = await expectStartupFailure({
      args: ["--no-open", "--port", String(holder.port)],
    });
    expect(stderr).toContain(String(holder.port));
  } finally {
    await holder.stop(true);
  }
});

test("invalid known variable aborts start-up", async () => {
  const { stderr } = await expectStartupFailure({ env: { LIVESPEC_XFF_DEPTH: "0" } });
  expect(stderr).toMatch(/LIVESPEC_XFF_DEPTH/);
});

test("takes the port from config.toml", async () => {
  const chosen = freePort();
  const data = await tempDir();
  await writeFile(join(data, "config.toml"), `[server]\nport = ${chosen}\nopen = false\n`);
  const { port, output, data: used } = await start({ dataDir: data, autoPort: false });
  expect(port).toBe(chosen);
  expect(await output()).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:${chosen}/$`, "m"));
  expect(await Bun.file(join(used, "browser.log")).exists()).toBe(false);
});

test("an invalid config.toml stops start-up", async () => {
  const data = await tempDir();
  await writeFile(join(data, "config.toml"), "[telemetry]\ntraces_sample_rate = 2\n");
  const { code, stderr } = await expectStartupFailure({ dataDir: data });
  expect(code).toBe(2);
  expect(stderr).toContain("config.toml: telemetry.traces_sample_rate");
});

test("a port from the environment that is in use is fatal", async () => {
  const holder = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  try {
    const { code, stderr } = await expectStartupFailure({
      env: { LIVESPEC_PORT: String(holder.port) },
    });
    expect(code).not.toBe(0);
    expect(stderr).toContain(String(holder.port));
  } finally {
    await holder.stop(true);
  }
});

test.each([
  ["--port 70000", ["--port", "70000"]],
  ["--bogus", ["--bogus"]],
])("invalid arguments (%s) exit with 2", async (_label, args) => {
  const { code } = await expectStartupFailure({ args });
  expect(code).toBe(2);
});

test("serves the app without a token", async () => {
  const { url } = await start({ args: ["--no-open"] });
  const response = await fetch(url);
  expect(response.status).toBe(200);
  expect(response.headers.get("set-cookie")).toBeNull();
});

test("old tokened link is served", async () => {
  const { url } = await start({ args: ["--no-open"] });
  const response = await fetch(`${url}?t=abc`);
  expect(response.status).toBe(200);
  expect(response.headers.get("set-cookie")).toBeNull();
});

test("localhost page load is redirected", async () => {
  const { port } = await start({ args: ["--no-open"] });
  const head = await rawRequest(port, `localhost:${port}`, { path: "/x?y=1" });
  expect(statusLine(head)).toContain("307");
  expect(head.toLowerCase()).toContain(`location: http://127.0.0.1:${port}/x?y=1`);
});

test("health on localhost", async () => {
  const { port } = await start({ args: ["--no-open"] });
  expect(statusLine(await rawRequest(port, `localhost:${port}`))).toContain("200");
});

test("refuses a foreign Origin", async () => {
  const { url } = await start({ args: ["--no-open"] });
  const response = await fetch(url, { headers: { origin: "http://evil.example" } });
  expect(response.status).toBe(403);
});

test("same-origin POST passes the application's CSRF check", async () => {
  const { port } = await start({ args: ["--no-open"] });
  const response = await fetch(`http://127.0.0.1:${port}/`, {
    method: "POST",
    headers: {
      origin: `http://127.0.0.1:${port}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: "a=1",
  });
  expect(response.status).not.toBe(403);
  expect(await response.text()).not.toContain("Cross-site");
});

test("refuses a rebound Host", async () => {
  const { port } = await start({ args: ["--no-open"] });
  expect(statusLine(await rawRequest(port, `evil.example:${port}`))).toMatch(/^HTTP\/1\.1 403/);
  expect(statusLine(await rawRequest(port, `127.0.0.1:${port}`))).toMatch(/^HTTP\/1\.1 200/);
});

test("second launch reuses the running instance", async () => {
  const first = await start({ args: ["--no-open"] });
  const firstUrl = await first.appUrl();
  const second = await spawnServer({ args: ["--no-open"], dataDir: first.data });
  const code = await Promise.race([
    second.proc.exited,
    Bun.sleep(5_000).then(() => "timeout" as const),
  ]);
  expect(code).toBe(0);
  await Bun.sleep(50);
  expect(second.capture.stdout.trim()).toBe(firstUrl);
  expect(second.capture.stdout).not.toContain("Listening on");
  expect(await Bun.file(join(first.data, "instance.json")).json()).toMatchObject({
    port: first.port,
  });
});

test("a second launch ignores LIVESPEC_PORT", async () => {
  const first = await start({ args: ["--no-open"] });
  const firstUrl = await first.appUrl();
  const other = freePort();
  const second = await spawnServer({
    dataDir: first.data,
    env: { LIVESPEC_PORT: String(other), LIVESPEC_OPEN: "false" },
  });
  const code = await Promise.race([
    second.proc.exited,
    Bun.sleep(5_000).then(() => "timeout" as const),
  ]);
  expect(code).toBe(0);
  await Bun.sleep(50);
  expect(second.capture.stdout.trim()).toBe(firstUrl);
  expect(new URL(second.capture.stdout.trim()).port).toBe(String(first.port));
  await expect(fetch(`http://127.0.0.1:${other}/_livespec/health`)).rejects.toThrow();
});

test("replaces a stale instance file", async () => {
  const data = await tempDir();
  await writeFile(join(data, "instance.json"), JSON.stringify({ pid: 999999, port: freePort() }));
  const { proc } = await start({ args: ["--no-open"], dataDir: data });
  const record = parseRecord(await readFile(join(data, "instance.json"), "utf8"));
  expect(record.pid).toBe(proc.pid);
});

test("opens the browser with the app URL", async () => {
  const { data } = await start();
  const log = join(data, "browser.log");
  let url = "";
  for (let i = 0; i < 100 && url === ""; i++) {
    if (await Bun.file(log).exists()) url = (await Bun.file(log).text()).trim();
    else await Bun.sleep(50);
  }
  expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
  expect((await fetch(url)).status).toBe(200);
});

test("instance file holds no token", async () => {
  const { data } = await start({ args: ["--no-open"] });
  const record = parseRecord(await Bun.file(join(data, "instance.json")).text());
  expect(Object.keys(record).toSorted()).toEqual(["pid", "port"]);
});

test("instance file from an older version", async () => {
  const first = await start({ args: ["--no-open"] });
  await writeFile(
    join(first.data, "instance.json"),
    JSON.stringify({ pid: first.proc.pid, port: first.port, token: "x" }),
  );
  const second = await spawnServer({ args: ["--no-open"], dataDir: first.data });
  const code = await Promise.race([
    second.proc.exited,
    Bun.sleep(5_000).then(() => "timeout" as const),
  ]);
  expect(code).toBe(0);
  await second.drained();
  expect(second.capture.stdout.trim()).toBe(`http://127.0.0.1:${first.port}/`);
});

test("a failed browser launch is not fatal", async () => {
  const { url, capture } = await start({ env: { LIVESPEC_BROWSER: FAIL_BROWSER } });
  for (let i = 0; i < 100 && !capture.stderr.includes("Could not open the browser"); i++) {
    await Bun.sleep(50);
  }
  expect(capture.stderr).toContain("Could not open the browser");
  expect((await fetch(new URL("/_livespec/health", url))).status).toBe(200);
});

test.skipIf(nonLoopbackIPv4() === undefined)("listens on loopback only", async () => {
  const { url, port } = await start({ args: ["--no-open"] });
  expect(new URL(url).hostname).toBe("127.0.0.1");
  const address = nonLoopbackIPv4() ?? "";
  await expect(Bun.connect({ hostname: address, port, socket: { data() {} } })).rejects.toThrow();
});

test("first start creates the database and log", async () => {
  const { data } = await start({ args: ["--no-open"] });
  expect(await Bun.file(join(data, "livespec.db")).exists()).toBe(true);
  expect(await Bun.file(join(data, "logs", "livespec.log")).exists()).toBe(true);
});

test("container failure stops start-up", async () => {
  const data = await tempDir();
  const dbPath = join(data, "missing", "dir", "x.db");
  const chosen = freePort();
  const { proc, capture, drained } = await spawnServer({
    args: ["--no-open", "--port", String(chosen)],
    dataDir: data,
    env: { LIVESPEC_STORAGE_DATABASE_PATH: dbPath },
  });
  const code = await Promise.race([proc.exited, Bun.sleep(5_000).then(() => "timeout" as const)]);
  expect(code).toBe(1);
  await drained();
  expect(capture.stderr).toContain("unable to open database file");
  expect(capture.stdout).not.toContain("Listening on");
  expect(await Bun.file(join(data, "instance.json")).exists()).toBe(false);
  await expect(fetch(`http://127.0.0.1:${chosen}/_livespec/health`)).rejects.toThrow();
});

test("second launch does not open the database", async () => {
  const first = await start({ args: ["--no-open"] });
  const second = await spawnServer({
    args: ["--no-open"],
    dataDir: first.data,
    env: { LIVESPEC_STORAGE_DATABASE_PATH: join(first.data, "missing", "x.db") },
  });
  const code = await Promise.race([
    second.proc.exited,
    Bun.sleep(5_000).then(() => "timeout" as const),
  ]);
  expect(code).toBe(0);
  await second.drained();
  expect(second.capture.stderr).toBe("");
});

test("MCP endpoint answers through the guard on both hosts", async () => {
  // Nothing in the executable issues session tokens yet; tests/web/mcp-route.test.ts covers the
  // authenticated delegate.
  const { port } = await start({ args: ["--no-open"] });
  const post = (headers: Record<string, string> = {}) =>
    fetch(`http://127.0.0.1:${port}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
  const unauthenticated = await post();
  expect(unauthenticated.status).toBe(401);
  expect(unauthenticated.headers.get("www-authenticate")).toBe("Bearer");
  const host = `localhost:${port}`;
  const viaLocalhost = await rawRequest(port, host, { method: "POST", path: "/mcp" });
  expect(statusLine(viaLocalhost)).toContain("401");
  const getLocalhost = await rawRequest(port, host, { method: "GET", path: "/mcp" });
  expect(statusLine(getLocalhost)).not.toContain("307");
  expect(statusLine(getLocalhost)).toMatch(/ 40[15] /);
  expect((await post({ origin: "https://evil.example" })).status).toBe(403);
});

/** The URL Kit's client opens for `waitingForYou(projectId)`: devalue JSON, base64url, no padding. */
function waitingForYouUrl(port: number, projectId: string): string {
  const hash = kitHash("src/lib/features/shell/remote/attention.remote.ts");
  const payload = Buffer.from(JSON.stringify([projectId])).toString("base64url");
  return `http://127.0.0.1:${port}/_app/remote/${hash}/waitingForYou?payload=${payload}`;
}

test("a quiet live query stays open, gets a heartbeat, and closing it leaves the server healthy", async () => {
  const { port } = await start({ args: ["--no-open"] });
  const client = new AbortController();
  const response = await fetch(waitingForYouUrl(port, "p1"), {
    headers: { accept: "text/event-stream" },
    signal: client.signal,
  });
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toStartWith("text/event-stream");

  const reader = bodyOf(response).getReader();
  const decoder = new TextDecoder();
  const opened = Date.now();
  const idleUntil = opened + 20_000;
  let received = "";
  let heartbeatAt = 0;
  let pending = reader.read();
  // Read until 20 s have passed: the stream must neither end nor fail (idleTimeout, timeout(0)).
  while (Date.now() < idleUntil) {
    const next = await Promise.race([
      pending,
      Bun.sleep(idleUntil - Date.now()).then(() => "idle" as const),
    ]);
    if (next === "idle") break;
    pending = reader.read();
    expect(next.done, `stream ended after ${Date.now() - opened} ms: ${received}`).toBe(false);
    received += decoder.decode(next.value, { stream: true });
    if (heartbeatAt === 0 && received.includes(": heartbeat\n\n")) heartbeatAt = Date.now();
  }
  expect(received).toStartWith("data: ");
  expect(heartbeatAt - opened).toBeGreaterThan(14_000);
  expect(heartbeatAt - opened).toBeLessThan(20_000);

  client.abort();
  await pending.catch(() => undefined);
  const health = await fetch(`http://127.0.0.1:${port}/_livespec/health`);
  expect(health.status).toBe(200);
  expect(await health.text()).toBe("ok");
}, 60_000);

test("a reported error names its source file", async () => {
  const ingest = await startFakeIngest();
  try {
    const { proc, port } = await start({
      args: ["--no-open"],
      env: { LIVESPEC_TELEMETRY_DSN: ingest.dsn },
    });
    const hash = kitHash("src/routes/telemetry.remote.ts");
    await fetch(`http://127.0.0.1:${port}/_app/remote/${hash}/raiseTestError`, {
      method: "POST",
      headers: { origin: `http://127.0.0.1:${port}`, "content-type": "application/json" },
      body: JSON.stringify({ payload: "" }),
    });
    // Shutdown flushes the telemetry queue.
    proc.kill("SIGTERM");
    await proc.exited;

    const error = itemsOf(ingest.envelopes()).find((item) => item.type === "event");
    // The stack must name the server chunk of the source module, not the compiled bundle.
    expect(JSON.stringify(error?.payload.exception)).toContain("telemetry.remote");
  } finally {
    await ingest.stop();
  }
});

/**
 * The `.js` files `task build:web` compiles into the binary. An ahead-of-time binary keeps function
 * names unevenly, so names can only be searched in this readable input.
 */
async function binaryInput(): Promise<string> {
  const cwd = resolve(ROOT, "apps/web/.svelte-kit/output/server");
  const files = await Array.fromAsync(new Bun.Glob("**/*.js").scan({ cwd, absolute: true }));
  const texts = await Promise.all(files.map((file) => readFile(file, "utf8")));
  return texts.join("\n");
}

test("the built server contains no development fixture code", async () => {
  const input = await binaryInput();
  // Positive control: a production function name, so an empty or moved input cannot pass.
  expect(input.includes("wireApp"), "wireApp").toBe(true);
  for (const needle of [
    "bumpFixture",
    "createFixtureSource",
    "dev-fixture",
    "r pressed",
    "seedUsageScenario",
    "countingReports",
    "restoreFixturePricing",
    "clearProjectUsage",
    "usageCalls",
    "setCostTarget",
  ]) {
    expect(input.includes(needle), needle).toBe(false);
  }

  // String literals survive compilation; the binary also embeds the client assets.
  const bytes = await readFile(resolve(ROOT, "apps/web/build/server"), "latin1");
  expect(bytes.includes("/_livespec/health"), "/_livespec/health").toBe(true);
  for (const needle of ["dev-fixture", "r pressed"]) {
    expect(bytes.includes(needle), needle).toBe(false);
  }
});
