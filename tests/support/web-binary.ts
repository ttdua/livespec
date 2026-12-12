import { expect } from "bun:test";
import { rmSync } from "node:fs";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { kitHash } from "../../apps/web/remote-files-plugin.ts";
import { ROOT } from "../repo/helpers";

const LISTENING = /Listening on (http:\/\/127\.0\.0\.1:\d+\/)/;

let built: Promise<string> | undefined;

/**
 * Builds the web app once per test process and returns a temp directory holding a copy of the
 * compiled `server`. Test files sharing it run in the same `bun test` process.
 */
export function builtServerDir(): Promise<string> {
  built ??= (async () => {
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
    const dir = await mkdtemp(join(tmpdir(), "livespec-telemetry-"));
    await copyFile(resolve(ROOT, "apps/web/build/server"), join(dir, "server"));
    process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
    return dir;
  })();
  return built;
}

export function freePort(): number {
  const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() });
  const { port } = probe;
  void probe.stop(true);
  if (port === undefined) throw new Error("no free port");
  return port;
}

export async function waitFor<T>(
  probe: () => T | undefined,
  what: string,
  ms = 10_000,
): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const found = probe();
    if (found !== undefined) return found;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await Bun.sleep(20);
  }
}

/**
 * The URL kit serves a remote function at: `/_app/remote/<hash>/<name>`, `<hash>` being kit's hash
 * of the file path relative to `apps/web`. A query argument goes in `?payload=`: devalue JSON in
 * base64url without padding (a plain JSON array whose first item is a string is valid devalue).
 */
export function remoteUrl(base: string, file: string, name: string, devalue?: unknown[]): URL {
  const url = new URL(`/_app/remote/${kitHash(file)}/${name}`, base);
  if (devalue !== undefined) {
    url.searchParams.set("payload", Buffer.from(JSON.stringify(devalue)).toString("base64url"));
  }
  return url;
}

export type RunningServer = {
  proc: Bun.Subprocess;
  base: string;
  data: string;
  out: { stdout: string; stderr: string };
  /** SIGTERM, expect a clean exit, wait for the output to drain. */
  stop(): Promise<void>;
  /** Kills the process if still running and removes the data directory. */
  dispose(): Promise<void>;
};

/** Starts the compiled server with a temp data dir; resolves once it listens. */
export async function launchServer(env: Record<string, string> = {}): Promise<RunningServer> {
  const dir = await builtServerDir();
  const data = await mkdtemp(join(tmpdir(), "livespec-data-"));
  const port = freePort();
  const proc = Bun.spawn(["./server", "--no-open", "--port", String(port)], {
    cwd: dir,
    env: {
      PATH: process.env.PATH ?? "",
      LIVESPEC_DATA_DIR: data,
      LIVESPEC_PORT: String(port),
      // adapter-bun assumes an `https` origin by default, so kit's remote same-origin check
      // rejects every POST from `http://127.0.0.1`; pin the real origin (pre-existing gap,
      // https://github.com/ttdua/livespec/issues/77).
      LIVESPEC_ORIGIN: `http://127.0.0.1:${port}`,
      ...env,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const out = { stdout: "", stderr: "" };
  const drains = (["stdout", "stderr"] as const).map(async (name) => {
    const decoder = new TextDecoder();
    for await (const chunk of proc[name]) out[name] += decoder.decode(chunk, { stream: true });
  });
  const dispose = async () => {
    if (proc.exitCode === null) proc.kill("SIGKILL");
    await proc.exited;
    await rm(data, { recursive: true, force: true });
  };
  try {
    const base = await waitFor(
      () => (proc.exitCode === null ? LISTENING.exec(out.stdout)?.[1] : `exited: ${out.stderr}`),
      "Listening on",
    );
    expect(base).toStartWith("http://");
    const stop = async () => {
      proc.kill("SIGTERM");
      expect(await proc.exited).toBe(0);
      await Promise.all(drains);
    };
    return { proc, base, data, out, stop, dispose };
  } catch (error) {
    await dispose();
    throw error;
  }
}
