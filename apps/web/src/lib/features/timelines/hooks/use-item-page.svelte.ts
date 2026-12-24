import type { TimelineRef } from "../domain.ts";
import { itemPage } from "../remote/timelines.remote.ts";

export interface ItemPage {
  /**
   * Leads to the view with the item's dialog open; rejects with a 404 when the project has no such
   * item. Await it at the top level of the page, outside any boundary, so the server answers with
   * the redirect or the 404.
   */
  opened(): Promise<void>;
}

/** The page link of a change or Shaping. */
export function useItemPage(page: () => TimelineRef & Readonly<{ projectId: string }>): ItemPage {
  return {
    async opened() {
      const { projectId, kind, id } = page();
      await itemPage({ projectId, kind, id });
    },
  };
}
