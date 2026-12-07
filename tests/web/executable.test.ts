import { afterAll, afterEach, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { greeting } from "../../apps/web/src/lib/greeting.ts";
import { ROOT } from "../repo/helpers";

setDefaultTimeout(30_000);

const LISTENING = /Listening on (http:\/\/127\.0\.0\.1:(\d+)\/)/;

let dir = "";
const running: Bun.Subprocess[] = [];

beforeAll(async () => {
  const build = Bun.spawn(["bun", "run", "--filter", "@livespec/web", "build"], {
    cwd: ROOT,
    env: { ...process.env, NODE_ENV: "production" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [code, stdout, stderr] = await Promise.all([
    build.exited,
    new Response(build.stdout).text(),
    new Response(build.stderr).text(),
  ]);
  if (code !== 0) console.error(stdout, stderr);
  expect(code).toBe(0);

  dir = await mkdtemp(join(tmpdir(), "livespec-web-"));
  await copyFile(resolve(ROOT, "apps/web/build/server"), join(dir, "server"));
}, 180_000);

afterEach(async () => {
  for (const proc of running.splice(0)) {
    proc.kill("SIGKILL");
    await proc.exited;
  }
});

afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

function spawnServer(env: Record<string, string>) {
  const proc = Bun.spawn(["./server"], {
    cwd: dir,
    env: { PATH: process.env.PATH ?? "", ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  running.push(proc);
  return proc;
}

async function start(env: Record<string, string> = {}) {
  const proc = spawnServer(env);
  let stdout = "";
  void (async () => {
    const decoder = new TextDecoder();
    for await (const chunk of proc.stdout) stdout += decoder.decode(chunk, { stream: true });
  })();

  const deadline = Date.now() + 10_000;
  let match = LISTENING.exec(stdout);
  while (!match) {
    if (Date.now() > deadline || proc.exitCode !== null) {
      const stderr = await new Response(proc.stderr).text();
      throw new Error(`server did not start:\n${stdout}\n${stderr}`);
    }
    await Bun.sleep(20);
    match = LISTENING.exec(stdout);
  }

  const output = async () => {
    await Bun.sleep(200);
    return stdout;
  };
  return { proc, url: match[1] ?? "", port: Number(match[2]), output };
}

async function expectStartupFailure(env: Record<string, string>) {
  const proc = spawnServer(env);
  const code = await Promise.race([proc.exited, Bun.sleep(5_000).then(() => "timeout" as const)]);
  expect(code).not.toBe("timeout");
  expect(code).not.toBe(0);
  return new Response(proc.stderr).text();
}

function freePort(): number {
  const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const { port } = probe;
  probe.stop(true);
  if (port === undefined) throw new Error("no free port");
  return port;
}

test("serves from an empty directory on the chosen port", async () => {
  const chosen = freePort();
  const { url, port, output } = await start({
    LIVESPEC_PORT: String(chosen),
    LIVESPEC_UNKNOWN_SETTING: "1",
  });

  expect(port).toBe(chosen);
  expect((await output()).match(/Listening on/g)).toHaveLength(1);

  const response = await fetch(url);
  expect(response.status).toBe(200);
  expect(await response.text()).toContain(greeting("livespec"));
});

test("serves embedded immutable assets", async () => {
  const { url } = await start();
  const html = await (await fetch(url)).text();
  const asset = /\/_app\/immutable\/[^"'\s)]+/.exec(html)?.[0];
  expect(asset).toBeDefined();

  const response = await fetch(new URL(asset ?? "", url));
  expect(response.status).toBe(200);
  expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0);
});

test("entry adds its own route", async () => {
  const { url } = await start();
  const response = await fetch(new URL("/_livespec/health", url));
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("ok");
});

test("SIGTERM stops the server", async () => {
  const { proc, url } = await start();
  proc.kill("SIGTERM");
  expect(await proc.exited).toBe(0);
  await expect(fetch(url)).rejects.toThrow();
});

test("picks a free port when LIVESPEC_PORT is unset", async () => {
  const { port } = await start();
  expect(port).toBeGreaterThan(0);
});

test("fails when the port is taken", async () => {
  const holder = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  try {
    await expectStartupFailure({ LIVESPEC_PORT: String(holder.port) });
  } finally {
    await holder.stop(true);
  }
});

test("invalid known variable aborts start-up", async () => {
  const stderr = await expectStartupFailure({ LIVESPEC_XFF_DEPTH: "0" });
  expect(stderr).toMatch(/LIVESPEC_XFF_DEPTH/);
});
