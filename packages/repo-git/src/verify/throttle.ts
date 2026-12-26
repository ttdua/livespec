export type OutputThrottleOptions = {
  readonly intervalMs: number;
  /** Starts a one-shot timer and returns its cancel function. */
  readonly schedule: (fn: () => void, ms: number) => () => void;
  readonly publish: (tail: string) => Promise<void>;
  /** Told of each publish that rejects; later tails are still published. */
  readonly onError: (error: unknown) => void;
};

export interface OutputThrottle {
  push(tail: string): void;
  /** Publishes a pending tail and resolves once every publish has settled. */
  flush(): Promise<void>;
  /** Stops all further publishing; a late timer is a no-op. */
  close(): void;
}

/** At most one publish per interval; a newer tail inside the window waits for it to close. */
export function createOutputThrottle(options: OutputThrottleOptions): OutputThrottle {
  let chain: Promise<void> = Promise.resolve();
  let pending: string | undefined;
  let cancelTimer: (() => void) | undefined;
  let closed = false;

  const send = (tail: string): void => {
    chain = chain.then(() => options.publish(tail)).catch(options.onError);
  };

  const openWindow = (): void => {
    cancelTimer = options.schedule(() => {
      cancelTimer = undefined;
      if (closed || pending === undefined) return;
      const tail = pending;
      pending = undefined;
      send(tail);
      openWindow();
    }, options.intervalMs);
  };

  return {
    push(tail) {
      if (closed) return;
      if (cancelTimer !== undefined) {
        pending = tail;
        return;
      }
      send(tail);
      openWindow();
    },
    async flush() {
      if (!closed && pending !== undefined) {
        const tail = pending;
        pending = undefined;
        send(tail);
      }
      await chain;
    },
    close() {
      closed = true;
      pending = undefined;
      cancelTimer?.();
      cancelTimer = undefined;
    },
  };
}
