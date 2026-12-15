/**
 * Whether the board must be re-read for a live token `<version>#<tick>`.
 * The first value only compares versions; later any new token is stale.
 */
export function isStale(
  boardVersion: string,
  token: string,
  previous: string | undefined,
): boolean {
  if (previous === undefined) return token.split("#")[0] !== boardVersion;
  return token !== previous;
}
