import { ConfigError, type AppConfig } from "@livespec/config";
import type { Scope } from "@livespec/di";
import { installApp } from "../composition/app-holder.ts";
import { closeAfterFailure } from "../composition/close-after-failure.ts";
import { openBrowser, type Spawner } from "./browser";
import { ensureDataDir } from "./data-dir";
import { guard, type FetchHandler } from "./guard";
import { acquireInstance, type InstanceResult } from "./instance";
import { listen } from "./listen";
import { withStreamHeartbeat } from "./stream-heartbeat";
import type { Timers } from "@livespec/contracts";
import {
  createShutdown,
  defaultRegistry,
  type ShutdownRegistry,
  type ShutdownReason,
} from "./shutdown";

/** The slice of `Bun.Server` the daemon uses; lets tests supply a fake without a real socket. */
export type RunningServer = Pick<Bun.Server<undefined>, "port" | "stop">;

export interface DaemonDeps {
  /** Resolves the start-up settings; rejects with `ConfigError` when they are invalid. */
  loadConfig: () => Promise<AppConfig>;
  /** Builds the app container once this process owns the instance; its failure aborts start-up. */
  compose: (config: AppConfig) => Promise<Scope>;
  pid: number;
  handler: FetchHandler;
  /** Sets the public origin the application sees. */
  setOrigin: (origin: string) => void;
  /** Called once the server listens, after `setOrigin`; a throw is reported and start-up goes on. */
  onListening: (app: Scope, origin: string) => void;
  serve: (port: number, fetch: FetchHandler) => RunningServer;
  spawn: Spawner;
  isAlive: (pid: number) => boolean;
  probe: (port: number) => Promise<boolean>;
  exit: (code: number) => void;
  out: (message: string) => void;
  err: (message: string) => void;
  onSignal: (signal: "SIGINT" | "SIGTERM", cb: () => void) => void;
  /** Hook registry run on shutdown; defaults to the one behind `onShutdown`. */
  registry?: ShutdownRegistry;
  /** Timers behind the stream heartbeat; defaults to the runtime's. */
  timers?: Timers;
  /** Test-only: budget for waiting on another starting instance (ms). */
  instanceWaitMs?: number;
}

type Acquired = Extract<InstanceResult, { kind: "acquired" }>;
type Running = Extract<InstanceResult, { kind: "running" }>;

const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const appUrl = (port: number): string => `http://127.0.0.1:${port}/`;

function present(url: string, config: AppConfig, deps: DaemonDeps): void {
  if (config.server.open) {
    openBrowser(url, { command: config.server.browser, spawn: deps.spawn, log: deps.err });
  } else {
    deps.out(url);
  }
}

function reportRunning(running: Running, config: AppConfig, deps: DaemonDeps): void {
  present(appUrl(running.port), config, deps);
  deps.exit(0);
}

/** Disposes the container once composition settles; a failed composition has nothing to dispose. */
async function disposeComposed(composing: Promise<Scope> | undefined): Promise<void> {
  await (await composing?.catch(() => undefined))?.dispose();
}

/** Hands the origin to the app; its failure is reported and never stops start-up. */
function notifyListening(deps: DaemonDeps, app: Scope, origin: string): void {
  try {
    deps.onListening(app, origin);
  } catch (error) {
    deps.err(`livespec: start after listen failed: ${message(error)}`);
  }
}

async function serveFresh(
  instance: Acquired,
  config: AppConfig,
  deps: DaemonDeps,
  registry: ShutdownRegistry,
): Promise<void> {
  let bound = 0;
  let server: RunningServer | undefined;
  let stopping = false;
  // Read through a function: TypeScript keeps the `false` it narrowed a `let` to across awaits.
  const isStopping = () => stopping;
  let composing: Promise<Scope> | undefined;
  const handler = guard({
    port: () => bound,
    handler: withStreamHeartbeat(
      deps.handler,
      deps.timers === undefined ? {} : { timers: deps.timers },
    ),
  });

  const shutdown = createShutdown({
    server: {
      stop: async (force) => {
        await server?.stop(force);
      },
    },
    hooks: registry,
    dispose: () => disposeComposed(composing),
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
    composing = deps.compose(config);
    const app = await composing;
    if (isStopping()) return;
    installApp(app);
    server = listen({ port: config.server.port, serve: (port) => deps.serve(port, handler) });
    if (server.port === undefined) {
      throw new Error("Server started without a port");
    }
    if (isStopping()) {
      await server.stop(true);
      return;
    }
    bound = server.port;
    const origin = `http://127.0.0.1:${bound}`;
    deps.setOrigin(origin);
    notifyListening(deps, app, origin);
    await instance.record(bound);
  } catch (error) {
    await closeAfterFailure(deps.err, [
      { name: "server", run: () => server?.stop(true) },
      { name: "app container", run: () => disposeComposed(composing) },
      { name: "instance file", run: () => instance.release() },
    ]);
    throw error;
  }
  if (isStopping()) return;
  deps.out(`Listening on ${appUrl(bound)}`);
  present(appUrl(bound), config, deps);
}

async function acquire(config: AppConfig, deps: DaemonDeps): Promise<InstanceResult> {
  await ensureDataDir(config.dataDir);
  return acquireInstance({
    dir: config.dataDir,
    pid: deps.pid,
    isAlive: deps.isAlive,
    probe: deps.probe,
    report: deps.err,
    ...(deps.instanceWaitMs === undefined ? {} : { waitMs: deps.instanceWaitMs }),
  });
}

export async function runDaemon(deps: DaemonDeps): Promise<void> {
  let config: AppConfig;
  try {
    config = await deps.loadConfig();
  } catch (error) {
    deps.err(message(error));
    deps.exit(error instanceof ConfigError ? error.exitCode : 1);
    return;
  }

  try {
    const instance = await acquire(config, deps);
    if (instance.kind === "running") return reportRunning(instance, config, deps);
    await serveFresh(instance, config, deps, deps.registry ?? defaultRegistry);
  } catch (error) {
    deps.err(message(error));
    deps.exit(1);
  }
}
