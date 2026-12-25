import { createRefreshGate } from "./refresh-gate.ts";

export type LiveFollowerDeps = Readonly<{
  /** The live token the shown data was read at; `undefined` when unknown or nothing is shown. */
  shown: () => string | undefined;
  refresh: () => Promise<void>;
  /** The page's own commands: their responses bring data, so no read starts while one runs. */
  cover: Readonly<{
    covered: () => boolean;
    /** Calls `listener` when the last command has ended; returns the unsubscribe. */
    onRelease: (listener: () => void) => () => void;
  }>;
  /** Calls `f` once in `ms` and returns its cancel. */
  after: (ms: number, f: () => void) => () => void;
}>;

export interface LiveFollower {
  /**
   * A live token arrived: reads the data again when it was not read at that token. `final` tells
   * that the data no longer changes; one read begun after that is the last. The same token again
   * does nothing, as a failed read is tried again by itself.
   */
  observe(token: string, final: boolean): void;
  /** Starts no further read. */
  dispose(): void;
}

/**
 * Keeps data current with a live token. One read runs at a time, at most one succeeds per token,
 * and tokens of a running command are compared with the shown data once it has ended.
 */
export function createLiveFollower(deps: LiveFollowerDeps): LiveFollower {
  const { shown, refresh, cover, after } = deps;
  let wanted: string | undefined;
  let read: string | undefined;
  let final = false;
  let complete = false;
  let disposed = false;

  const released = (): Promise<void> =>
    new Promise((resolve) => {
      const off = cover.onRelease(() => {
        off();
        resolve();
      });
    });

  async function catchUp(): Promise<void> {
    while (cover.covered()) await released();
    if (disposed || complete || wanted === read || wanted === shown()) return;
    const token = wanted;
    const isLast = final;
    await refresh();
    read = token;
    complete = isLast;
  }

  const gate = createRefreshGate(catchUp, after);

  return {
    observe(token, isFinal) {
      final = isFinal;
      if (complete || token === wanted) return;
      wanted = token;
      void gate.request(token);
    },
    dispose() {
      disposed = true;
      gate.dispose();
    },
  };
}
