/** The last reload of a live value. */
export type LiveAttempt = Readonly<{
  value: string | null;
  /** How often its reload failed; 0 while it runs for the first time or once it succeeded. */
  failures: number;
  /** The delay after the last failure has passed. */
  waited: boolean;
}>;

const RETRY_DELAYS_MS = [1000, 2000, 4000] as const;

/** The wait before trying a failed reload again; `undefined` once the retries are used up. */
export const reloadRetryDelay = (failures: number): number | undefined =>
  RETRY_DELAYS_MS[failures - 1];

export type LiveState = Readonly<{
  /** The dialog's kind follows live data. */
  live: boolean;
  /** Version of the shown item; `undefined` when no item is shown. */
  rendered: string | undefined;
  /** The stream's version; `null` once the item is gone, `undefined` until known. */
  latest: string | null | undefined;
  tried: LiveAttempt | undefined;
  /** The item is loading, or a command of the page covers it. */
  busy: boolean;
}>;

/**
 * Whether a dialog reloads its item now. One successful reload per live value: an item newer than a
 * lagging stream stays different from `latest` and must not reload in a loop. A failed one is tried
 * again, as that value may be the item's last.
 */
export function liveStep(state: LiveState): "none" | "reload" {
  const { live, rendered, latest, tried, busy } = state;
  if (!live || busy || latest === undefined) return "none";
  if (tried?.value === latest && !(tried.failures > 0 && tried.waited)) return "none";
  // `null` matches "no item shown": "Not found" is already up to date.
  return latest === (rendered ?? null) ? "none" : "reload";
}
