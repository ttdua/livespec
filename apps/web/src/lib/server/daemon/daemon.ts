import { parseDaemonArgs, UsageError, type DaemonArgs } from "./args";
import { openBrowser, type Spawner } from "./browser";
import { ensureDataDir, resolveDataDir } from "./data-dir";
import { guard, type FetchHandler } from "./guard";
import { acquireInstance, type InstanceResult } from "./instance";
import { listen } from "./listen";
import {
  createShutdown,
  defaultRegistry,
  type ShutdownRegistry,
  type ShutdownReason,
} from "./shutdown";
import { createToken } from "./token";

export interface DaemonDeps {
  argv: readonly string[];
  env: Record<string, string | undefined>;
  platform: NodeJS.Platform;
  home: string;
  pid: number;
  handler: FetchHandler;
  serve: (port: number, fetch: FetchHandler) => Bun.Server<undefined>;
  spawn: Spawner;
  isAlive: (pid: number) => boolean;
  probe: (port: number) => Promise<boolean>;
  exit: (code: number) => void;
  out: (message: string) => void;
  err: (message: string) => void;
  onSignal: (signal: "SIGINT" | "SIGTERM", cb: () => void) => void;
  /** Hook registry run on shutdown; defaults to the one behind `onShutdown`. */
  registry?: ShutdownRegistry;
  /** Test-only: budget for waiting on another starting instance (ms). */
  instanceWaitMs?: number;
}

type Acquired = Extract<InstanceResult, { kind: "acquired" }>;
type Running = Extract<InstanceResult, { kind: "running" }>;

const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const tokenedUrl = (port: number, token: string): string => `http://127.0.0.1:${port}/?t=${token}`;

function present(url: string, args: DaemonArgs, deps: DaemonDeps): void {
  if (args.open) {
    openBrowser(url, { platform: deps.platform, env: deps.env, spawn: deps.spawn, log: deps.err });
  } else {
    deps.out(url);
  }
}

function reportRunning(running: Running, args: DaemonArgs, deps: DaemonDeps): void {
  present(tokenedUrl(running.port, running.token), args, deps);
  deps.exit(0);
}

async function serveFresh(
  instance: Acquired,
  args: DaemonArgs,
  deps: DaemonDeps,
  registry: ShutdownRegistry,
): Promise<void> {
  const token = createToken();
  let bound = 0;
  let server: Bun.Server<undefined> | undefined;
  let stopping = false;
  const handler = guard({ port: () => bound, token, handler: deps.handler });

  const shutdown = createShutdown({
    server: { stop: async (force) => void (await server?.stop(force)) },
    hooks: registry,
    cleanup: () => instance.release(),
    exit: deps.exit,
    log: deps.err,
  });
  const onSignal = (signal: ShutdownReason) => () => {
    stopping = true;
    void shutdown(signal);
  };
  deps.onSignal("SIGINT", onSignal("SIGINT"));
  deps.onSignal("SIGTERM", onSignal("SIGTERM"));

  try {
    server = listen({ port: args.port, serve: (port) => deps.serve(port, handler) });
    if (server.port === undefined) {
      throw new Error("Server started without a port");
    }
    if (stopping) {
      await server.stop(true);
      return;
    }
    bound = server.port;
    await instance.record(bound, token);
  } catch (error) {
    await server?.stop(true).catch(() => undefined);
    await instance.release();
    throw error;
  }
  if (stopping) return;
  deps.out(`Listening on http://127.0.0.1:${bound}/`);
  present(tokenedUrl(bound, token), args, deps);
}

async function acquire(deps: DaemonDeps): Promise<InstanceResult> {
  const dir = resolveDataDir(deps.env, deps.platform, deps.home);
  await ensureDataDir(dir);
  return acquireInstance({
    dir,
    pid: deps.pid,
    isAlive: deps.isAlive,
    probe: deps.probe,
    waitMs: deps.instanceWaitMs,
  });
}

export async function runDaemon(deps: DaemonDeps): Promise<void> {
  let args: DaemonArgs;
  try {
    args = parseDaemonArgs(deps.argv);
  } catch (error) {
    deps.err(message(error));
    deps.exit(error instanceof UsageError ? error.exitCode : 1);
    return;
  }

  try {
    const instance = await acquire(deps);
    if (instance.kind === "running") return reportRunning(instance, args, deps);
    await serveFresh(instance, args, deps, deps.registry ?? defaultRegistry);
  } catch (error) {
    deps.err(message(error));
    deps.exit(1);
  }
}
