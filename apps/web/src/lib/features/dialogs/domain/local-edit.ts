import type { DraftEntry } from "./draft-buffer.ts";

/**
 * The edit a dialog still shows in place of the stored draft once `saved` was stored: none when it
 * is `local` itself, else `local`, which was made while the save ran. A failed save calls nothing.
 */
export const editAfterSave = <T>(
  local: DraftEntry<T> | undefined,
  saved: DraftEntry<T>,
): DraftEntry<T> | undefined => (local === saved ? undefined : local);
