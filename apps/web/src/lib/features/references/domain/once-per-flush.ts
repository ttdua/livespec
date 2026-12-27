/**
 * Calls `read` once per `key` until the key is dropped; calls before that get the same promise.
 * `read` must queue its request for a later task, as a `query.batch` does.
 */
export type OncePerFlush = (key: string, read: () => Promise<void>) => Promise<void>;

/**
 * A key is dropped in a microtask, so a read is shared only while its request is not sent. Calls of
 * one synchronous run share it, and so do those of microtasks queued before the first call.
 */
export function createOncePerFlush(): OncePerFlush {
  const reads = new Map<string, Promise<void>>();
  return (key, read) => {
    const known = reads.get(key);
    if (known !== undefined) return known;
    queueMicrotask(() => {
      reads.delete(key);
    });
    const started = read();
    reads.set(key, started);
    return started;
  };
}
