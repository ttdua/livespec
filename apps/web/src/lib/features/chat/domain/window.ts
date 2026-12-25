import type { ChatPageView, PagePosition } from "./views.ts";

/** The most pages of a conversation that are loaded at once. */
export const WINDOW_PAGES = 5;

/** The newest messages, wherever the chat ends when they are read. */
export const NEWEST_PAGE: PagePosition = {};

/** The positions of the loaded pages, newest first; 1 to `WINDOW_PAGES` of them. */
export type PageWindow = readonly PagePosition[];

/** Whether `window` is only `NEWEST_PAGE`, so it moves with the newest message. */
export const isFollowing = (window: PageWindow): boolean =>
  window.length === 1 && window.every((at) => pageKey(at) === pageKey(NEWEST_PAGE));

/** The position that reads the messages of `newest` again, also after newer ones arrived. */
export const anchorOf = (newest: ChatPageView): PagePosition => ({
  direction: "newer",
  ...(newest.next === undefined ? {} : { cursor: newest.next }),
});

/** The position of the page before `page`; `undefined` without a page or without older messages. */
export const olderThan = (page: ChatPageView | undefined): PagePosition | undefined =>
  page?.next === undefined ? undefined : { direction: "older", cursor: page.next };

/** The position of the page after `page`; `undefined` without a page or without newer messages. */
export const newerThan = (page: ChatPageView | undefined): PagePosition | undefined =>
  page?.previous === undefined ? undefined : { direction: "newer", cursor: page.previous };

/** `window` with `at` as its oldest page; the newest page is dropped above `WINDOW_PAGES`. */
export const withOlder = (window: PageWindow, at: PagePosition): PageWindow =>
  [...window, at].slice(-WINDOW_PAGES);

/** `window` with `at` as its newest page; the oldest page is dropped above `WINDOW_PAGES`. */
export const withNewer = (window: PageWindow, at: PagePosition): PageWindow =>
  [at, ...window].slice(0, WINDOW_PAGES);

/** A key that is equal for positions that read the same page. */
export const pageKey = (at: PagePosition): string =>
  `${at.direction ?? "older"}:${at.cursor ?? ""}`;

/** The positions of `wanted` that `named` does not hold. */
export const missedPages = (
  named: readonly PagePosition[],
  wanted: readonly PagePosition[],
): readonly PagePosition[] => {
  const namedKeys = new Set(named.map(pageKey));
  return wanted.filter((at) => !namedKeys.has(pageKey(at)));
};
