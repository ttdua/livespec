import { retryDelay } from "#lib/shared/domain/retry-delay.ts";

export interface RefreshGate {
  /**
   * Refreshes for a live token, one refresh at a time. Tokens that arrive meanwhile cause one more
   * at its end; a token already refreshed for causes none. Resolves once no refresh runs, also
   * after a failure: `run` reports its own errors. A failed refresh of the last token is tried
   * again after `retryDelay`; a new token or a success starts the count again.
   */
  request(token: string): Promise<void>;
  /** Cancels a pending retry; nothing is refreshed afterwards. */
  dispose(): void;
}

/** `after` calls `f` once in `ms` and returns its cancel. */
export function createRefreshGate(
  run: () => Promise<void>,
  after: (ms: number, f: () => void) => () => void,
): RefreshGate {
  let wanted: string | undefined;
  let refreshed: string | undefined;
  let failures = 0;
  let busy = false;
  let disposed = false;
  let idle = Promise.resolve();
  let cancelRetry: (() => void) | undefined;

  const isOutdated = (token: string | undefined): boolean => !disposed && wanted !== token;

  function dropRetry(): void {
    cancelRetry?.();
    cancelRetry = undefined;
  }

  function retryLater(): void {
    failures += 1;
    const delay = retryDelay(failures);
    if (delay === undefined) return;
    cancelRetry = after(delay, () => {
      cancelRetry = undefined;
      idle = refresh();
    });
  }

  async function succeeds(): Promise<boolean> {
    try {
      await run();
      return true;
    } catch {
      return false;
    }
  }

  async function refresh(): Promise<void> {
    busy = true;
    let token: string | undefined;
    let done: boolean;
    do {
      token = wanted;
      done = await succeeds();
      refreshed = done ? token : undefined;
    } while (isOutdated(token));
    busy = false;
    if (done) failures = 0;
    else if (!disposed) retryLater();
  }

  return {
    async request(token) {
      if (disposed) return;
      if (token !== wanted) failures = 0;
      wanted = token;
      if (!busy && token !== refreshed) {
        dropRetry();
        idle = refresh();
      }
      await idle;
    },
    dispose() {
      disposed = true;
      dropRetry();
    },
  };
}
