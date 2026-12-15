/**
 * Whether the board must be re-read for a live token `<version>#<tick>`.
 * Tick 0 is the first value of a (re)connected stream: only its version is compared with the
 * board's, whatever `previous` was. Later ticks are stale when they differ from `previous`.
 */
export function isStale(
  boardVersion: string,
  token: string,
  previous: string | undefined,
): boolean {
  const [version, tick] = token.split("#");
  if (previous === undefined || tick === "0") return version !== boardVersion;
  return token !== previous;
}
