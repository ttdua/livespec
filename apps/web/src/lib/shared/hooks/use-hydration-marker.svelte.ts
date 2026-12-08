/**
 * Marks `<html data-hydrated>` once the app has hydrated; e2e tests wait for it before calling
 * remote functions from the page.
 */
export function useHydrationMarker(): void {
  $effect(() => {
    document.documentElement.dataset.hydrated = "";
  });
}
