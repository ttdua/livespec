import { itemVersion } from "#lib/features/dialogs/domain.ts";

/** Whether Submit is disabled: stale content, a view behind the item, or an answer on its way. */
export const isAnswerBlocked = (s: {
  stale: boolean;
  viewVersion: string;
  itemVersion: string;
  sending: boolean;
}): boolean => s.stale || s.sending || itemVersion(s.viewVersion) !== itemVersion(s.itemVersion);
