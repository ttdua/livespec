export type ShutdownReason = "SIGINT" | "SIGTERM";

export type ShutdownHook = () => void | Promise<void>;

export interface ShutdownRegistry {
  add(name: string, hook: ShutdownHook): void;
  run(log: (message: string) => void): Promise<void>;
  close(): void;
}

export interface ShutdownDeps {
  server: { stop(force?: boolean): Promise<void> };
  hooks: ShutdownRegistry;
  /** Disposes the app container; runs after the hooks. A failure is logged. */
  dispose?: () => Promise<void>;
  cleanup: () => Promise<void>;
  exit: (code: number) => void;
  log: (message: string) => void;
  drainMs?: number;
}

const DEFAULT_DRAIN_MS = 10_000;

export function createRegistry(): ShutdownRegistry {
  const entries: { name: string; hook: ShutdownHook }[] = [];
  let closed = false;

  return {
    add(name, hook) {
      if (closed) throw new Error(`Cannot register shutdown hook "${name}": shutdown has begun`);
      entries.push({ name, hook });
    },
    close() {
      closed = true;
    },
    async run(log) {
      for (const { name, hook } of entries) {
        try {
          await hook();
        } catch (error) {
          log(`Shutdown hook "${name}" failed: ${errorMessage(error)}`);
        }
      }
    },
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Stops the server gracefully; force-closes it if it has not drained within `drainMs`.
 * A failing stop is logged and never thrown, so the remaining shutdown steps still run.
 */
async function drain(
  server: ShutdownDeps["server"],
  drainMs: number,
  log: ShutdownDeps["log"],
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), drainMs);
  });
  try {
    const outcome = await Promise.race([server.stop().then(() => "stopped" as const), timeout]);
    if (outcome === "timeout") {
      log(`Server did not drain within ${drainMs} ms; forcing stop`);
      await server.stop(true);
    }
  } catch (error) {
    log(`Server failed to stop: ${errorMessage(error)}`);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Builds the signal handler. The first call closes the registry, drains the server, runs the
 * hooks, disposes the container, emits `sveltekit:shutdown`, awaits cleanup and exits 0. A call while stopping exits 1
 * at once without awaiting anything.
 */
export function createShutdown(deps: ShutdownDeps): (reason: ShutdownReason) => Promise<void> {
  let stopping = false;

  return async (reason) => {
    if (stopping) {
      deps.exit(1);
      return;
    }
    stopping = true;
    deps.hooks.close();
    await drain(deps.server, deps.drainMs ?? DEFAULT_DRAIN_MS, deps.log);
    await deps.hooks.run(deps.log);
    try {
      await deps.dispose?.();
    } catch (error) {
      deps.log(`Container disposal failed: ${errorMessage(error)}`);
    }
    emitShutdown(reason, deps.log);
    try {
      await deps.cleanup();
    } catch (error) {
      deps.log(`Shutdown cleanup failed: ${errorMessage(error)}`);
    }
    deps.exit(0);
  };
}

/**
 * Calls each `sveltekit:shutdown` listener in its own try/catch. Bun reports a throwing
 * `process` listener as uncaught instead of throwing from `emit`, so `emit` alone cannot guard it.
 */
function emitShutdown(reason: ShutdownReason, log: ShutdownDeps["log"]): void {
  const events = process as NodeJS.EventEmitter;
  for (const listener of events.rawListeners("sveltekit:shutdown")) {
    try {
      listener.call(events, reason);
    } catch (error) {
      log(`sveltekit:shutdown listener failed: ${errorMessage(error)}`);
    }
  }
}

/** @internal registry behind `onShutdown`; `runDaemon` runs it on shutdown. */
export const defaultRegistry = createRegistry();

/**
 * Registers a named hook on the default registry. Hooks run one at a time in registration
 * order during shutdown; a throwing hook is logged and the rest still run. A hook that never
 * resolves stalls shutdown until a second SIGINT/SIGTERM, which exits 1 at once. Throws once
 * shutdown has begun.
 */
export const onShutdown: ShutdownRegistry["add"] = (name, hook) => defaultRegistry.add(name, hook);
