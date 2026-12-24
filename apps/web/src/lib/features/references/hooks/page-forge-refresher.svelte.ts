import { QueuedForgeRefresher, type ForgeRefresher } from "../domain/forge-refresher.ts";
import { refreshForgeItems, resolveForgeItem } from "../remote/references.remote.ts";

let refresher: ForgeRefresher | undefined;

function createPageRefresher(): ForgeRefresher {
  const created = new QueuedForgeRefresher({
    now: () => Date.now(),
    schedule: (fn, ms) => {
      const timer = setTimeout(fn, ms);
      return () => clearTimeout(timer);
    },
    visible: () => document.visibilityState === "visible",
    send: async (projectId, shown, force) => {
      const items = shown.map(({ kind, number }) => ({ kind, number }));
      await refreshForgeItems({ projectId, items, force }).updates(
        ...items.map((item) => resolveForgeItem({ projectId, ...item })),
      );
    },
  });
  document.addEventListener("visibilitychange", () => created.woke());
  window.addEventListener("focus", () => created.woke());
  return created;
}

/** The one refresher of the page, created on first use. Call it only in the browser. */
export function pageForgeRefresher(): ForgeRefresher {
  refresher ??= createPageRefresher();
  return refresher;
}
