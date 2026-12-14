/** Whether a live docs version means the loaded view is stale (it was read at another version). */
export function viewIsStale(viewVersion: string, liveVersion: string | undefined): boolean {
  return liveVersion !== undefined && liveVersion !== viewVersion;
}
