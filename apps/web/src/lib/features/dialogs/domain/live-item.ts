export type LiveState = Readonly<{
  /** The dialog's kind follows live data. */
  live: boolean;
  /** Version of the shown item; `undefined` when no item is shown. */
  rendered: string | undefined;
  /** The stream's version; `null` once the item is gone, `undefined` until known. */
  latest: string | null | undefined;
  /** The last `latest` a reload ran for. */
  tried: string | null | undefined;
  /** The item is loading, or a command of the page covers it. */
  busy: boolean;
}>;

/**
 * Whether a dialog reloads its item now. One reload per live value: an item newer than a lagging
 * stream stays different from `latest` and must not reload in a loop.
 */
export function liveStep(state: LiveState): "none" | "reload" {
  const { live, rendered, latest, tried, busy } = state;
  if (!live || busy || latest === undefined || latest === tried) return "none";
  // `null` matches "no item shown": "Not found" is already up to date.
  return latest === (rendered ?? null) ? "none" : "reload";
}
