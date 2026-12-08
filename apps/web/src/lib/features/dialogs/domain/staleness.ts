/** True when both versions are known and differ; `null` latest means the item is gone. */
export function isStale(rendered: string | undefined, latest: string | null | undefined): boolean {
  if (rendered === undefined || latest === undefined) return false;
  return rendered !== latest;
}
