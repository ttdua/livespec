import type { DialogDrafts } from "./drafts.repository.ts";

/** The saved draft value, or `null` when there is none (remote functions cannot return `undefined`). */
export async function readDraft(drafts: DialogDrafts, key: string): Promise<unknown | null> {
  return (await drafts.get(key)) ?? null;
}
