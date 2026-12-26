/** Calls `read` once per `key` and task; later calls of the task get the same promise. */
export type OncePerTask = (key: string, read: () => Promise<void>) => Promise<void>;

/**
 * `defer` calls `next` in a later task, in the order of the calls. It is called before `read`, so a
 * key is dropped before anything `read` defers itself, such as sending the read.
 */
export function createOncePerTask(defer: (next: () => void) => void): OncePerTask {
  const reads = new Map<string, Promise<void>>();
  return (key, read) => {
    const known = reads.get(key);
    if (known !== undefined) return known;
    defer(() => {
      reads.delete(key);
    });
    const started = read();
    reads.set(key, started);
    return started;
  };
}
