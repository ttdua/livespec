/** Splits a `<epoch>.<count>` stamp. */
function parseStamp(stamp: string): { epoch: string; count: number } {
  const dot = stamp.lastIndexOf(".");
  return { epoch: stamp.slice(0, dot), count: Number(stamp.slice(dot + 1)) };
}

/**
 * Whether a view read at stamp `version` is behind the `live` stamp: its count is lower within the
 * same epoch, or the epochs differ. A view newer than the live stamp is not stale.
 */
export function isStale(version: string, live: string): boolean {
  const view = parseStamp(version);
  const current = parseStamp(live);
  return view.epoch !== current.epoch || view.count < current.count;
}
