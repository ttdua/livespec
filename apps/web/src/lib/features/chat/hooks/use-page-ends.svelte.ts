import { BOTTOM_SLACK } from "#lib/shared/domain/scroll-end.ts";
import type { ChatPages } from "./use-chat-pages.svelte.ts";
import type { ChatScroll } from "./use-chat-scroll.svelte.ts";

/** Calls `reached` when `end` is in view inside `root`, now or later; returns the stop. */
function watchEnd(root: HTMLElement, end: HTMLElement, reached: () => void): () => void {
  const observer = new IntersectionObserver(
    (hits) => {
      if (hits.some((hit) => hit.isIntersecting)) reached();
    },
    { root, rootMargin: `${BOTTOM_SLACK}px 0px` },
  );
  observer.observe(end);
  return () => observer.disconnect();
}

/**
 * Loads the next page of `pages` when `top` or `bottom`, the elements around the messages, scrolls
 * into view inside `list`. An end still in view after the loaded pages changed loads again.
 */
export function usePageEnds(
  list: () => HTMLElement | undefined,
  top: () => HTMLElement | undefined,
  bottom: () => HTMLElement | undefined,
  pages: ChatPages,
  scroll: ChatScroll,
): void {
  const watch = (
    end: () => HTMLElement | undefined,
    direction: "older" | "newer",
    hasMore: () => boolean,
  ): void => {
    $effect(() => {
      const root = list();
      const node = end();
      const loaded = pages.window;
      if (root === undefined || node === undefined || !hasMore()) return undefined;
      return watchEnd(root, node, () => {
        if (pages.window === loaded) void pages.load(direction, (change) => scroll.swap(change));
      });
    });
  };
  watch(top, "older", () => pages.hasOlder);
  watch(bottom, "newer", () => pages.hasNewer);
}
