// Usage: bun scripts/measure-binary.ts [--out <json>]
// Builds the web app, then reports the compiled binary size and the median
// time (5 starts) from spawn to the first 200 on /_livespec/health.
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const BINARY = join(ROOT, "apps/web/build/server");
const RUNS = 5;

async function freePort(): Promise<number> {
  const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("") });
  const port = probe.port ?? 0;
  await probe.stop(true);
  return port;
}

async function startOnce(): Promise<number> {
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
    while (performance.now() < deadline) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/_livespec/health`);
        if (res.status === 200) return performance.now() - began;
      } catch {
        // not listening yet
      }
      await Bun.sleep(5);
    }
    throw new Error("binary did not become healthy within 15s");
  } finally {
    proc.kill("SIGKILL");
    await proc.exited;
    await rm(data, { recursive: true, force: true });
  }
}

const build = Bun.spawn(["bun", "run", "build"], {
  cwd: ROOT,
  env: { ...process.env, NODE_ENV: "production" },
  stdout: "inherit",
  stderr: "inherit",
});
if ((await build.exited) !== 0) throw new Error("build failed");

const times: number[] = [];
for (let i = 0; i < RUNS; i++) times.push(await startOnce());
times.sort((a, b) => a - b);
const result = {
  sizeBytes: (await stat(BINARY)).size,
  startMs: Math.round(times[Math.floor(RUNS / 2)] ?? 0),
};

const outIndex = process.argv.indexOf("--out");
const out = outIndex >= 0 ? process.argv[outIndex + 1] : undefined;
if (out !== undefined && out !== "") await writeFile(out, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result));
