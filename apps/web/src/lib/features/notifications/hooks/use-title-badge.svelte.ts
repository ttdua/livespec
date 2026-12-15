import { badgedTitle } from "../domain/title.ts";

/** Prefixes the tab title with the waiting count and re-applies it when the page rewrites the title. */
export function useTitleBadge(count: () => number): void {
  $effect(() => {
    const n = count();
    const apply = () => {
      const next = badgedTitle(document.title, n);
      if (next !== document.title) document.title = next;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => {
      observer.disconnect();
      const plain = badgedTitle(document.title, 0);
      if (plain !== document.title) document.title = plain;
    };
  });
}
