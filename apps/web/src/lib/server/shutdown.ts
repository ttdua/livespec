export type ShutdownReason = "SIGINT" | "SIGTERM";

/**
 * Builds the signal handler: the first call stops `server`, emits `sveltekit:shutdown` and
 * exits 0; a call while stopping exits 1 so a second signal never leaves the process hanging.
 */
export function createShutdown(
  server: { stop(): Promise<void> },
  exit: (code: number) => void,
): (reason: ShutdownReason) => Promise<void> {
  let stopping = false;

  return async (reason) => {
    if (stopping) {
      exit(1);
      return;
    }
    stopping = true;
    await server.stop();
    (process as NodeJS.EventEmitter).emit("sveltekit:shutdown", reason);
    exit(0);
  };
}
