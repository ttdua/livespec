import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { NEWEST_PAGE, type PageWindow } from "../domain/window.ts";

const FIRST_WINDOW: PageWindow = [NEWEST_PAGE];
const windows = new SvelteMap<string, PageWindow>();
const anchors = new Map<string, string>();
const seen = new SvelteMap<string, string>();
const opened = new Set<string>();
const reopening = new SvelteSet<string>();

/** The loaded pages; only the newest one until others were set. */
export const pageWindow = (projectId: string): PageWindow => windows.get(projectId) ?? FIRST_WINDOW;

export function setPageWindow(projectId: string, pages: PageWindow): void {
  windows.set(projectId, pages);
}

/** The message to bring into view on opening; `undefined` when the user was at the bottom. */
export const scrollAnchor = (projectId: string): string | undefined => anchors.get(projectId);

export function rememberAnchor(projectId: string, messageId: string | undefined): void {
  if (messageId === undefined) anchors.delete(projectId);
  else anchors.set(projectId, messageId);
}

/** The newest message when the view was last at the bottom. */
export const seenId = (projectId: string): string | undefined => seen.get(projectId);

export function rememberSeen(projectId: string, messageId: string | undefined): void {
  if (messageId === undefined) seen.delete(projectId);
  else seen.set(projectId, messageId);
}

/** Whether the chat was open before in this tab. */
export const wasOpen = (projectId: string): boolean => opened.has(projectId);

export function markOpened(projectId: string): void {
  opened.add(projectId);
}

/** Whether the chat was opened again and still reads its remembered pages. */
export const isReopening = (projectId: string): boolean => reopening.has(projectId);

export function setReopening(projectId: string, value: boolean): void {
  if (value) reopening.add(projectId);
  else reopening.delete(projectId);
}
