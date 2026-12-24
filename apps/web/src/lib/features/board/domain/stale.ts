/** Splits a `<epoch>.<count>` stamp. */
function parseStamp(stamp: string): { epoch: string; count: number } {
  const dot = stamp.lastIndexOf(".");
  return { epoch: stamp.slice(0, dot), count: Number(stamp.slice(dot + 1)) };
}

/**
 * Whether the board read at stamp `boardVersion` is behind the live token's stamp: its count is
 * lower within the same epoch, or the epochs differ. A board newer than the token is not stale.
 */
export function isStale(boardVersion: string, token: string): boolean {
  const board = parseStamp(boardVersion);
  const live = parseStamp(token);
  return board.epoch !== live.epoch || board.count < live.count;
}
