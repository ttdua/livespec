import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { copyFile, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ROOT } from "../../repo/helpers";

setDefaultTimeout(60_000);

const DSN = "http://bundle-check@127.0.0.1:1/1";
const SECRET = "bundle-check";
const LISTENING = /Listening on (http:\/\/127\.0\.0\.1:\d+\/)/;
const CLIENT_DIRS = ["apps/web/.svelte-kit/output/client", "apps/web/build/client"];

let dir = "";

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
  dir = await mkdtemp(join(tmpdir(), "livespec-bundle-"));
  await copyFile(resolve(ROOT, "apps/web/build/server"), join(dir, "server"));
}, 180_000);

afterAll(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
});

async function filesUnder(root: string): Promise<string[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true }).catch(() => []);
  return entries.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
}

async function waitFor<T>(probe: () => T | undefined, what: string): Promise<T> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const found = probe();
    if (found !== undefined) return found;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await Bun.sleep(20);
  }
}

test("DSN never bundled: the server renders it, no client asset contains it", async () => {
  const data = await mkdtemp(join(tmpdir(), "livespec-data-"));
  const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const port = probe.port;
  void probe.stop(true);
  const proc = Bun.spawn(["./server", "--no-open", "--port", String(port)], {
    cwd: dir,
    env: {
      PATH: process.env.PATH ?? "",
      LIVESPEC_DATA_DIR: data,
      LIVESPEC_TELEMETRY_DSN: DSN,
      LIVESPEC_PORT: String(port),
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  let stdout = "";
  const drains = (["stdout", "stderr"] as const).map(async (name) => {
    const decoder = new TextDecoder();
    for await (const chunk of proc[name]) {
      if (name === "stdout") stdout += decoder.decode(chunk, { stream: true });
    }
  });
  try {
    const base = await waitFor(() => LISTENING.exec(stdout)?.[1], "Listening on");
    const page = await fetch(base);
    const html = await page.text();
    expect(html).toContain(SECRET);
    expect(html).toContain('id="livespec-telemetry"');
  } finally {
    proc.kill("SIGTERM");
    await proc.exited;
    await Promise.all(drains);
    await rm(data, { recursive: true, force: true });
  }

  const files = (await Promise.all(CLIENT_DIRS.map((d) => filesUnder(resolve(ROOT, d))))).flat();
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    expect(await readFile(file, "utf8").catch(() => ""), file).not.toContain(SECRET);
  }
}, 120_000);

test("browser tracing uses the Svelte 5 variant: no client asset bundles the removed $app/stores", async () => {
  // Kit 3's `$app/stores` stub throws `app_stores_removed`; the svelte4 tracing variant imports it,
  // so the string is in a client asset exactly when the wrong variant was bundled.
  const files = (await Promise.all(CLIENT_DIRS.map((d) => filesUnder(resolve(ROOT, d))))).flat();
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    expect(await readFile(file, "utf8").catch(() => ""), file).not.toContain("app_stores_removed");
  }
});

test("Production build has no fixtures: no fixture command name in the build output", async () => {
  const roots = [...CLIENT_DIRS, "apps/web/build", "apps/web/.svelte-kit/output/server"];
  const files = (await Promise.all(roots.map((d) => filesUnder(resolve(ROOT, d))))).flat();
  expect(files.length).toBeGreaterThan(0);
  const names = ["seedAccounts", "seedConnection", "seedRepositories", "LIVESPEC_DEV_FIXTURE"];
  for (const file of files) {
    const text = await readFile(file, "latin1").catch(() => "");
    for (const name of names) expect(text, `${file} contains ${name}`).not.toContain(name);
  }
});
