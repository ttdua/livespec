import { itemVersion } from "#lib/features/dialogs/domain.ts";

/** Whether the shown content is outdated: stale, or a view behind the item. */
export const isAnswerOutdated = (s: {
  stale: boolean;
  viewVersion: string;
  itemVersion: string;
}): boolean => s.stale || itemVersion(s.viewVersion) !== itemVersion(s.itemVersion);
