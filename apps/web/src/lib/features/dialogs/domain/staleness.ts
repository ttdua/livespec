import { itemVersion } from "./item-version.ts";

/** True when both versions are known and differ; `null` latest means the item is gone. */
export function isStale(rendered: string | undefined, latest: string | null | undefined): boolean {
  if (rendered === undefined || latest === undefined) return false;
  return rendered !== latest;
}

/**
 * Whether "Content changed" shows: the item parts of the two versions differ, and either no own
 * command runs (`covered`) or the banner is already `shown`.
 */
export function showsStale({
  rendered,
  latest,
  covered,
  shown,
}: {
  rendered: string | undefined;
  latest: string | null | undefined;
  covered: boolean;
  shown: boolean;
}): boolean {
  if (!isStale(itemVersion(rendered) ?? undefined, itemVersion(latest))) return false;
  return !covered || shown;
}
