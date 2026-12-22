import { expect } from "bun:test";
import { rmSync } from "node:fs";
import { copyFile, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { kitHash } from "../../apps/web/remote-files-plugin.ts";
import { ROOT } from "../repo/helpers";

const LISTENING = /Listening on (http:\/\/127\.0\.0\.1:\d+\/)/;

/**
 * Fails when `build:web` is stale in `root`, without running it. Call it before a test spawns a
 * task that depends on `build:web`: that task would rebuild while other workers read the output.
 */
export function requirePreparedWebBuild(root: string = ROOT): void {
  const status = Bun.spawnSync(["task", "--status", "build:web"], { cwd: root });
  if (status.exitCode !== 0) {
    throw new Error(
      `the web build in ${root} is not current: run \`task build:web\` first\n${status.stderr.toString()}`,
    );
  }
}

/**
 * Copies the compiled `server` that `task build:web` prepared into a new temp directory and
 * returns it. Tests never build: parallel workers would collide on Vite's one-build lock.
 */
export async function copyPreparedServer(prefix: string): Promise<string> {
  const server = resolve(ROOT, "apps/web/build/server");
  if (!(await stat(server).catch(() => undefined))) {
    throw new Error(`${server} is missing: run \`task build:web\` first`);
  }
  const dir = await mkdtemp(join(tmpdir(), prefix));
  await copyFile(server, join(dir, "server"));
  return dir;
}

let built: Promise<string> | undefined;

/** A temp directory holding a copy of the prepared `server`, shared by the tests of one process. */
export function builtServerDir(): Promise<string> {
  built ??= copyPreparedServer("livespec-telemetry-").then((dir) => {
    process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
    return dir;
  });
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
  ms = 25_000,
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
