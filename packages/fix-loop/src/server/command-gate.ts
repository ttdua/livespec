/** Holds the commands back until opened and turns them away once the service is disposed. */
export type CommandGate = {
  open(): void;
  /** Resolves once open; rejects when the service is disposed, also for later calls. */
  pass(): Promise<void>;
};

export function createCommandGate(disposed: AbortSignal): CommandGate {
  const opened = Promise.withResolvers<void>();
  disposed.addEventListener("abort", () => opened.resolve(), { once: true });
  return {
    open: () => opened.resolve(),
    async pass() {
      await opened.promise;
      if (disposed.aborted) throw new Error("the fix loop is disposed");
    },
  };
}
