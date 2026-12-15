/** Whether the board read at `boardVersion` (an event stamp) is behind the live token's stamp. */
export function isStale(boardVersion: string, token: string): boolean {
  return token !== boardVersion;
}
