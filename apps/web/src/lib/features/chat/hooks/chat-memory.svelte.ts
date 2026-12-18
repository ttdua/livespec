import { SvelteMap } from "svelte/reactivity";

/**
 * What the chat of a project remembers while the tab is open: the older pages the user loaded and
 * the message at the top of the viewport. Module level on purpose: closing the dialog unmounts the
 * chat, and opening it again restores both.
 */
const cursors = new SvelteMap<string, readonly string[]>();
const anchors = new Map<string, string>();

export const loadedCursors = (projectId: string): readonly string[] => cursors.get(projectId) ?? [];

export function rememberCursor(projectId: string, cursor: string): void {
  const loaded = loadedCursors(projectId);
  if (!loaded.includes(cursor)) cursors.set(projectId, [...loaded, cursor]);
}

/** The message to bring into view on opening; `undefined` when the user was at the bottom. */
export const scrollAnchor = (projectId: string): string | undefined => anchors.get(projectId);

export function rememberAnchor(projectId: string, messageId: string | undefined): void {
  if (messageId === undefined) anchors.delete(projectId);
  else anchors.set(projectId, messageId);
}
