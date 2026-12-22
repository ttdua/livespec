// Usage: bun scripts/measure-binary.ts [--out <json>]
// Builds the web app, then reports the compiled binary size, the median time
// (5 starts) from spawn to the first 200 on /_livespec/health, and the median
// resident memory of those starts, each read after 200 requests to `/`.
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const BINARY = join(ROOT, "apps/web/build/server");
const RUNS = 5;
const REQUESTS_BEFORE_MEMORY = 200;

type Start = { startMs: number; rssBytes: number };

async function freePort(): Promise<number> {
  const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("") });
  const port = probe.port ?? 0;
  await probe.stop(true);
  return port;
}

/** Resident memory of `pid` in bytes (`ps` reports KiB). */
function residentBytes(pid: number): number {
  const ps = Bun.spawnSync(["ps", "-o", "rss=", "-p", String(pid)]);
  const kib = Number(ps.stdout.toString().trim());
  if (ps.exitCode !== 0 || !(kib > 0)) throw new Error(`ps could not read the memory of ${pid}`);
  return kib * 1024;
}

async function memoryUnderRequests(base: string, pid: number): Promise<number> {
  for (let i = 0; i < REQUESTS_BEFORE_MEMORY; i++) {
    const res = await fetch(base);
    if (!res.ok) throw new Error(`GET ${base} answered ${res.status}`);
    await res.arrayBuffer();
  }
  return residentBytes(pid);
}

async function startOnce(): Promise<Start> {
  const data = await mkdtemp(join(tmpdir(), "livespec-measure-"));
  const port = await freePort();
  const began = performance.now();
  const proc = Bun.spawn([BINARY, "--no-open", "--port", String(port)], {
    env: { PATH: process.env.PATH ?? "", LIVESPEC_DATA_DIR: data },
    stdout: "ignore",
    stderr: "ignore",
  });
  try {
    const deadline = began + 15_000;
    let healthy: number | undefined;
    while (performance.now() < deadline) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/_livespec/health`);
        if (res.status === 200) {
          healthy = performance.now() - began;
          break;
        }
      } catch {
        // not listening yet
      }
      await Bun.sleep(5);
    }
    if (healthy === undefined) throw new Error("binary did not become healthy within 15s");
    const rssBytes = await memoryUnderRequests(`http://127.0.0.1:${port}/`, proc.pid);
    return { startMs: healthy, rssBytes };
  } finally {
    proc.kill("SIGKILL");
    await proc.exited;
    await rm(data, { recursive: true, force: true });
  }
}

const build = Bun.spawn(["task", "build:web"], {
  cwd: ROOT,
  env: { ...process.env, NODE_ENV: "production" },
  stdout: "inherit",
  stderr: "inherit",
});
if ((await build.exited) !== 0) throw new Error("build failed");

function median(values: number[]): number {
  return Math.round(values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0);
}

const starts: Start[] = [];
for (let i = 0; i < RUNS; i++) starts.push(await startOnce());
const result = {
  sizeBytes: (await stat(BINARY)).size,
  startMs: median(starts.map((start) => start.startMs)),
  rssBytes: median(starts.map((start) => start.rssBytes)),
};

const outIndex = process.argv.indexOf("--out");
const out = outIndex >= 0 ? process.argv[outIndex + 1] : undefined;
if (out !== undefined && out !== "") await writeFile(out, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result));
