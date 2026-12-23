import type { ChatPages } from "./use-chat-pages.svelte.ts";
import type { ChatScroll } from "./use-chat-scroll.svelte.ts";

/** Loads the next older page of `pages` when `top` scrolls into view inside `list`, keeping the view. */
export function useOlderPages(
  list: () => HTMLElement | undefined,
  top: () => HTMLElement | undefined,
  pages: ChatPages,
  scroll: ChatScroll,
): void {
  $effect(() => {
    const node = top();
    const root = list();
    if (node === undefined || root === undefined) return undefined;
    const observer = new IntersectionObserver(
      (hits) => {
        if (hits.some((hit) => hit.isIntersecting) && pages.hasOlder)
          void scroll.keepView(() => pages.loadOlder());
      },
      { root },
    );
    observer.observe(node);
    return () => observer.disconnect();
  });
}
